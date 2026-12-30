import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { sendTestEmail, adminResetPassword, updateTdsRule, addCategory, updateCategory, saveNamingPattern, saveFileNamePattern } from "@/app/actions";
import { ensureDefaultCategories } from "@/lib/categories";
import { getSetting, NAMING_PATTERN_KEY } from "@/lib/settings";
import { FILE_PATTERN_KEY, DEFAULT_FILE_PATTERN, invoiceFileBase } from "@/lib/filename";
import { DEFAULT_NAMING_PATTERN, renderReference } from "@/lib/naming";
import { fromPaise } from "@/lib/money";
import { SubmitButton } from "@/app/SubmitButton";

export const dynamic = "force-dynamic";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string; error?: string; pwreset?: string; pwerror?: string; ruleupdated?: string; ruleerror?: string; catok?: string; caterror?: string; patok?: string; paterror?: string; fnok?: string; fnerror?: string }>;
}) {
  const user = await requireUser(["HR", "ADMIN"]);
  const { sent, error, pwreset, pwerror, ruleupdated, ruleerror, catok, caterror, patok, paterror, fnok, fnerror } = await searchParams;
  const filePattern = await getSetting(FILE_PATTERN_KEY, DEFAULT_FILE_PATTERN);
  const fileExample = invoiceFileBase(filePattern, { vendor: "Genius Computer Systems", invoiceNumber: "200", billDate: new Date("2026-10-01T10:00:00+05:30"), payDate: new Date("2026-10-07T10:00:00+05:30") });
  await ensureDefaultCategories();
  const categories = await prisma.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const pattern = await getSetting(NAMING_PATTERN_KEY, DEFAULT_NAMING_PATTERN);
  const example = renderReference(pattern, {
    categoryCode: categories.find((c) => c.active)?.code ?? "IT",
    vendorName: "Acme Traders",
    date: new Date(),
    seq: 1,
  }).reference;
  const rules = await prisma.tdsRule.findMany({ where: { active: true }, orderBy: { section: "asc" } });
  const users = await prisma.user.findMany({ where: { passwordHash: { not: null } }, orderBy: { role: "asc" } });

  return (
    <div>
      <div className="pageheader">
        <h1>Settings</h1>
        <div className="sub">Email, TDS rules and team.</div>
      </div>

      <div className="card">
        <h2>Email (SMTP)</h2>
        {sent && <div className="badge green" style={{ marginBottom: 10 }}>Mail sent to {user.email} ✓ Check spam/quarantine if it hasn’t arrived.</div>}
        {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>Email test not sent: {error}</div>}
        <p className="muted">Send a test email to yourself ({user.email}) to check the SMTP connection.</p>
        <form action={sendTestEmail}><SubmitButton pendingText="Sending…">Send test email</SubmitButton></form>
      </div>

      <div className="card">
        <h2>TDS rules</h2>
        {ruleupdated && <div className="badge green" style={{ marginBottom: 10 }}>Rule updated ✓</div>}
        {ruleerror && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{ruleerror}</div>}
        {user.role === "ADMIN" ? (
          <>
            <p className="muted">Rates and thresholds drive every TDS suggestion. Update them here when the law changes — confirm values with your CA first.</p>
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead><tr><th>Nature of expense</th><th>Section</th><th>Rate %</th><th>Individual/HUF %</th><th>Threshold ₹</th><th></th></tr></thead>
                <tbody>
                  {rules.map((r) => (
                    <tr key={r.id}>
                      <td>{r.natureOfExpense}</td>
                      <td>{r.section}</td>
                      <td colSpan={4} style={{ padding: 0 }}>
                        <form action={updateTdsRule} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.4fr auto", gap: 8, alignItems: "center", padding: "6px 12px" }}>
                          <input type="hidden" name="id" value={r.id} />
                          <input name="ratePercent" type="number" step="0.01" min="0" max="100" defaultValue={r.ratePercent} required />
                          <input name="ratePercentIndividual" type="number" step="0.01" min="0" max="100" defaultValue={r.ratePercentIndividual ?? ""} placeholder="—" />
                          <input name="thresholdRupees" type="number" step="1" min="0" defaultValue={fromPaise(r.thresholdAnnualPaise)} required />
                          <SubmitButton className="secondary" pendingText="Saving…">Save</SubmitButton>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <table>
            <thead><tr><th>Nature of expense</th><th>Section</th><th>Rate %</th></tr></thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}><td>{r.natureOfExpense}</td><td>{r.section}</td><td>{r.ratePercent}%</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted" style={{ marginTop: 10 }}>
          TDS is charged on the taxable value (GST excluded when shown separately). A missing PAN forces 20%.
          The individual/HUF rate (194C) applies when the vendor PAN's 4th letter is P or H.
          Thresholds are advisory: a single invoice below one is flagged but still gets a suggested deduction.
        </p>
      </div>

      {user.role === "ADMIN" && (
        <>
          <div className="card">
            <h2>Invoice categories</h2>
            {catok && <div className="badge green" style={{ marginBottom: 10 }}>Saved ✓</div>}
            {caterror && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{caterror}</div>}
            <p className="muted">Uploaders pick one of these on every invoice. A category's short code is fixed once created, so names already issued never change; switching one off hides it from the upload form.</p>
            {categories.map((c) => (
              <form action={updateCategory} key={c.id} style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto", gap: 8, alignItems: "center", marginBottom: 8 }}>
                <input type="hidden" name="id" value={c.id} />
                <input name="name" defaultValue={c.name} maxLength={40} required />
                <span className="badge gray" title="Used in invoice references">{c.code}</span>
                <button name="op" value="save" className="secondary" type="submit">Rename</button>
                <button name="op" value="toggle" className={c.active ? "ghost" : undefined} type="submit">{c.active ? "Switch off" : "Switch on"}</button>
              </form>
            ))}
            <form action={addCategory} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, marginTop: 12 }}>
              <input name="name" placeholder="New category, e.g. Admin" maxLength={40} required />
              <SubmitButton pendingText="Adding…">Add category</SubmitButton>
            </form>
          </div>

          <div className="card">
            <h2>Invoice naming</h2>
            {patok && <div className="badge green" style={{ marginBottom: 10 }}>Pattern saved ✓</div>}
            {paterror && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{paterror}</div>}
            <p className="muted">
              Every invoice gets a reference when HR confirms it. Placeholders:{" "}
              <code>{"{CAT}"}</code> category code, <code>{"{FY}"}</code> financial year (Apr–Mar),{" "}
              <code>{"{YYYY}"}</code> <code>{"{MM}"}</code> year and month, <code>{"{VENDOR}"}</code> vendor,{" "}
              <code>{"{SEQ:4}"}</code> running number (required, restarts when the other parts change).
            </p>
            <form action={saveNamingPattern} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
              <input name="pattern" defaultValue={pattern} maxLength={60} required />
              <SubmitButton pendingText="Saving…">Save pattern</SubmitButton>
            </form>
            <p style={{ marginTop: 10 }}>Next invoice would be named: <strong>{example}</strong></p>
            <p className="muted">Changing the pattern only affects invoices confirmed from now on.</p>
          </div>

          <div className="card">
            <h2>File name (Drive copies, downloads)</h2>
            {fnok && <div className="badge green" style={{ marginBottom: 10 }}>File name pattern saved ✓</div>}
            {fnerror && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{fnerror}</div>}
            <p className="muted">
              How HR files each invoice. Placeholders: <code>{"{VENDOR}"}</code> vendor (lower-case, no spaces), <code>{"{INVNO}"}</code> invoice number,{" "}
              <code>{"{BILLDT}"}</code> bill date, <code>{"{PAYDT}"}</code> latest payment date (both DDMMYYYY; shows Pending until paid). The Drive copy is renamed when a payment is recorded.
            </p>
            <form action={saveFileNamePattern} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
              <input name="pattern" defaultValue={filePattern} maxLength={120} required />
              <SubmitButton pendingText="Saving…">Save</SubmitButton>
            </form>
            <p style={{ marginTop: 10 }}>Example: <strong>{fileExample}</strong></p>
          </div>
        </>
      )}

      <div className="card">
        <h2>Team</h2>
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td><span className="badge gray">{u.role}</span></td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted" style={{ marginTop: 10 }}>Each person can change their own password from <strong>Account</strong> (top right).</p>
      </div>

      {user.role === "ADMIN" && (
        <div className="card">
          <h2>Reset a password (admin)</h2>
          {pwreset && <div className="badge green" style={{ marginBottom: 10 }}>Password reset ✓</div>}
          {pwerror && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{pwerror}</div>}
          <p className="muted">Use this if someone is locked out, or to rotate the seeded demo passwords now that the app is live.</p>
          {users.map((u) => (
            <form action={adminResetPassword} key={u.id} className="row2" style={{ alignItems: "end", marginBottom: 10 }}>
              <input type="hidden" name="userId" value={u.id} />
              <div>
                <label style={{ marginTop: 0 }}>{u.name} ({u.email})</label>
                <input name="newPassword" type="password" placeholder="New password (min 8 chars)" minLength={8} required />
              </div>
              <div><SubmitButton className="secondary" pendingText="Setting…">Set password</SubmitButton></div>
            </form>
          ))}
        </div>
      )}
    </div>
  );
}
