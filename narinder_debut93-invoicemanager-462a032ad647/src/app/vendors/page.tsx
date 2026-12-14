import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function VendorsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireUser(["SUBMITTER", "HR", "ADMIN", "APPROVER"]);
  const { q } = await searchParams;

  const vendors = await prisma.vendor.findMany({
    where: q
      ? { OR: [{ name: { contains: q } }, { pan: { contains: q } }, { gstin: { contains: q } }] }
      : undefined,
    include: { _count: { select: { submissions: true } } },
    orderBy: { name: "asc" },
    take: 300,
  });

  return (
    <div>
      <div className="pageheader" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1>Vendors</h1>
          <div className="sub">{vendors.length} vendor{vendors.length === 1 ? "" : "s"} in the master database.</div>
        </div>
        <a className="btn" href="/vendors/new">+ Add vendor</a>
      </div>
      <div className="card">
        <form method="get" className="row2">
          <div>
            <label>Search (name / PAN / GSTIN)</label>
            <input name="q" defaultValue={q ?? ""} />
          </div>
          <div style={{ alignSelf: "end" }}>
            <button type="submit">Search</button>
          </div>
        </form>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>Name</th><th>PAN</th><th>GSTIN</th><th>Bank</th><th>Invoices</th></tr></thead>
          <tbody>
            {vendors.map((v) => (
              <tr key={v.id}>
                <td><a href={`/vendors/${v.id}`}>{v.name}</a></td>
                <td>{v.pan ?? "—"}</td>
                <td>{v.gstin ?? "—"}</td>
                <td>{v.bankAccountNumber ? "✓" : "—"}</td>
                <td>{v._count.submissions}</td>
              </tr>
            ))}
            {vendors.length === 0 && <tr><td colSpan={5} className="muted">No vendors yet. They&apos;re created automatically as invoices are processed, or add one manually.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
