import { requireUser } from "@/lib/auth";
import { changePassword } from "@/app/actions";
import { SubmitButton } from "@/app/SubmitButton";

export const dynamic = "force-dynamic";

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ changed?: string; error?: string }>;
}) {
  const user = await requireUser();
  const { changed, error } = await searchParams;

  return (
    <div style={{ maxWidth: 480 }}>
      <div className="pageheader">
        <h1>My account</h1>
        <div className="sub">{user.name} · {user.email}</div>
      </div>

      <div className="card">
        <h2>Change password</h2>
        {changed && <div className="badge green" style={{ marginBottom: 10 }}>Password changed ✓</div>}
        {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>{error}</div>}
        <form action={changePassword}>
          <label>Current password</label>
          <input name="currentPassword" type="password" required autoComplete="current-password" />
          <label>New password</label>
          <input name="newPassword" type="password" required minLength={8} autoComplete="new-password" />
          <label>Confirm new password</label>
          <input name="confirmPassword" type="password" required minLength={8} autoComplete="new-password" />
          <div style={{ marginTop: 16 }}>
            <SubmitButton pendingText="Changing…">Change password</SubmitButton>
          </div>
        </form>
        <p className="muted" style={{ marginTop: 10 }}>At least 8 characters.</p>
      </div>
    </div>
  );
}
