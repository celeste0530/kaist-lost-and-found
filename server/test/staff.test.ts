// FR-10 staff account management.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { type Api, SEED, dbQuery, startApi } from "./helpers";

describe("FR-10 staff accounts", () => {
  let api: Api;
  before(async () => {
    api = await startApi();
  });
  after(async () => {
    await api.close();
  });

  it("lists every account for administrators, without password data", async () => {
    const admin = await api.login(SEED.admin);
    const res = await admin.get("/api/staff");
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 5);
    for (const s of res.body) {
      assert.deepEqual(Object.keys(s).sort(), ["centerId", "displayName", "email", "id", "role"]);
    }
  });

  it("is for administrators only", async () => {
    assert.equal((await api.client().get("/api/staff")).status, 401);
    const staff = await api.login(SEED.staff1);
    assert.equal((await staff.get("/api/staff")).status, 403);
    assert.equal((await staff.put("/api/staff/2", { displayName: "Me", centerId: 2 })).status, 403, "staff cannot move themselves");
  });

  describe("create", () => {
    it("creates a Staff account even when role Administrator is sent", async () => {
      const admin = await api.login(SEED.admin);
      const res = await admin.post("/api/staff", {
        email: "new.staff@lostfound.test",
        password: "newpass123",
        displayName: "New staff",
        centerId: 3,
        role: "Administrator",
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.role, "Staff");
      assert.equal(res.body.centerId, 3);
      const [row] = await dbQuery<{ password_hash: string }>("SELECT password_hash FROM staff_user WHERE user_id = ?", [
        res.body.id,
      ]);
      assert.match(row.password_hash, /^\$2[aby]\$12\$/, "the password is stored as a bcrypt hash");
      assert.equal((await api.client().post("/api/auth/login", { email: "new.staff@lostfound.test", password: "newpass123" })).status, 200);
    });

    it("rejects a duplicate email in any letter case (409)", async () => {
      const admin = await api.login(SEED.admin);
      const res = await admin.post("/api/staff", {
        email: SEED.staff1.toUpperCase(),
        password: "newpass123",
        displayName: "Duplicate",
        centerId: 1,
      });
      assert.equal(res.status, 409);
    });

    it("rejects a deleted or unknown center and a short password (400)", async () => {
      const admin = await api.login(SEED.admin);
      const base = { email: "x@lostfound.test", password: "newpass123", displayName: "X" };
      assert.equal((await admin.post("/api/staff", { ...base, centerId: 5 })).status, 400);
      assert.equal((await admin.post("/api/staff", { ...base, centerId: 999 })).status, 400);
      const short = await admin.post("/api/staff", { ...base, password: "short", centerId: 1 });
      assert.equal(short.status, 400);
      assert.match(short.body.error, /^password: /);
    });
  });

  describe("edit", () => {
    it("moves a staff member to another center without moving their items", async () => {
      const admin = await api.login(SEED.admin);
      const before = await dbQuery<{ n: number }>("SELECT COUNT(*) AS n FROM item WHERE registered_by = 5 AND center_id = 4");
      const res = await admin.put("/api/staff/5", { displayName: "Moved staff", centerId: 3 });
      assert.equal(res.status, 200);
      assert.equal(res.body.centerId, 3);
      const after = await dbQuery<{ n: number }>("SELECT COUNT(*) AS n FROM item WHERE registered_by = 5 AND center_id = 4");
      assert.equal(after[0].n, before[0].n);
    });

    it("keeps the password unless a new one is sent", async () => {
      const admin = await api.login(SEED.admin);
      assert.equal((await admin.put("/api/staff/4", { displayName: "Kept", centerId: 3 })).status, 200);
      await api.login("staff3@lostfound.test"); // old password still works

      assert.equal((await admin.put("/api/staff/4", { displayName: "Reset", centerId: 3, password: "brandnew123" })).status, 200);
      const old = await api.client().post("/api/auth/login", { email: "staff3@lostfound.test", password: SEED.password });
      assert.equal(old.status, 401);
      await api.login("staff3@lostfound.test", "brandnew123");
    });

    it("cannot edit an administrator, an unknown account, or assign a deleted center", async () => {
      const admin = await api.login(SEED.admin);
      assert.equal((await admin.put("/api/staff/1", { displayName: "Admin", centerId: 1 })).status, 404);
      assert.equal((await admin.put("/api/staff/999", { displayName: "Ghost", centerId: 1 })).status, 404);
      assert.equal((await admin.put("/api/staff/2", { displayName: "Staff", centerId: 5 })).status, 400);
    });
  });

  describe("delete", () => {
    // How many records name user 3 (staff2), and how many already have an empty staff column.
    const countRecords = async () => {
      const [r] = await dbQuery<Record<string, number>>(
        `SELECT
           (SELECT COUNT(*) FROM item) AS items,
           (SELECT COUNT(*) FROM item WHERE registered_by = 3) AS registered,
           (SELECT COUNT(*) FROM item WHERE returned_by = 3) AS returned,
           (SELECT COUNT(*) FROM item_status_history WHERE changed_by = 3) AS history,
           (SELECT COUNT(*) FROM item WHERE registered_by IS NULL) AS registeredNull,
           (SELECT COUNT(*) FROM item WHERE status = 'Returned' AND returned_by IS NULL) AS returnedNull,
           (SELECT COUNT(*) FROM item_status_history WHERE changed_by IS NULL) AS historyNull`,
      );
      return r;
    };

    it("deletes the account, ends its login, and keeps its records with the staff columns cleared", async () => {
      const admin = await api.login(SEED.admin);
      const session = await api.login(SEED.staff2);
      const before = await countRecords();
      assert.ok(before.registered > 0 && before.returned > 0 && before.history > 0, "the seed has records by user 3");
      const publicList = await api.client().get("/api/items?centerId=2");
      const accounts = (await admin.get("/api/staff")).body.length;

      const res = await admin.delete("/api/staff/3");
      assert.equal(res.status, 204);

      assert.equal((await session.get("/api/auth/me")).status, 401, "existing session stops working");
      const login = await api.client().post("/api/auth/login", { email: SEED.staff2, password: SEED.password });
      assert.equal(login.status, 401);
      assert.equal(login.body.error, "Incorrect email or password.", "same answer as an unknown email");
      assert.equal((await admin.get("/api/staff")).body.length, accounts - 1);

      const after = await countRecords();
      assert.equal(after.items, before.items, "no item is deleted");
      assert.equal(after.registered + after.returned + after.history, 0, "nothing names the deleted account");
      assert.equal(after.registeredNull, before.registeredNull + before.registered);
      assert.equal(after.returnedNull, before.returnedNull + before.returned);
      assert.equal(after.historyNull, before.historyNull + before.history);
      assert.deepEqual((await api.client().get("/api/items?centerId=2")).body, publicList.body, "items are still listed");

      assert.equal((await admin.delete("/api/staff/3")).status, 404, "already deleted");
    });

    it("lets a new account reuse the email without taking over the old records", async () => {
      const admin = await api.login(SEED.admin);
      const res = await admin.post("/api/staff", {
        email: SEED.staff2,
        password: "newpass123",
        displayName: "New staff2",
        centerId: 2,
      });
      assert.equal(res.status, 201);
      assert.notEqual(res.body.id, 3, "ids are not reused");
      const [r] = await dbQuery<{ n: number }>("SELECT COUNT(*) AS n FROM item WHERE registered_by = ?", [res.body.id]);
      assert.equal(r.n, 0);
    });

    it("cannot delete an administrator or an unknown account, and is for administrators only", async () => {
      const admin = await api.login(SEED.admin);
      assert.equal((await admin.delete("/api/staff/1")).status, 404);
      assert.equal((await admin.delete("/api/staff/999")).status, 404);
      const staff = await api.login(SEED.staff1);
      assert.equal((await staff.delete("/api/staff/4")).status, 403);
      assert.equal((await api.client().delete("/api/staff/4")).status, 401);
    });

    it("the database still refuses new records without a staff user", async () => {
      await assert.rejects(
        dbQuery(
          `INSERT INTO item (center_id, registered_by, name, category, found_date, found_location, description)
           VALUES (1, NULL, 'x', 'Other', '2026-11-01', ST_GeomFromText('POINT(127.36 36.37)'), 'x')`,
        ),
        /registered_by is required/,
      );
      await assert.rejects(
        dbQuery("INSERT INTO item_status_history (item_id, from_status, to_status, changed_by) VALUES (4, 'Available', 'Removed', NULL)"),
        /changed_by is required/,
      );
      await assert.rejects(
        dbQuery("UPDATE item SET status = 'Returned', return_date = NOW() WHERE item_id = 4"),
        /returned_by is required/,
      );
      const [item] = await dbQuery<{ status: string }>("SELECT status FROM item WHERE item_id = 4");
      assert.equal(item.status, "Available");
    });
  });
});
