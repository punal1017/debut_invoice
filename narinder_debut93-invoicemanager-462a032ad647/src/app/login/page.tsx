import { doLogin } from "@/app/actions";
import { currentUser, homePathForRole } from "@/lib/auth";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/app/SubmitButton";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const user = await currentUser();
  if (user) redirect(homePathForRole(user.role));

  return (
    <div style={{ maxWidth: 380, margin: "40px auto" }}>
      <h1>Sign in</h1>
      {error && <div className="card" style={{ background: "#fee2e2", borderColor: "#ef4444" }}>Invalid email or password.</div>}
      <form action={doLogin} className="card">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required />
        <div style={{ marginTop: 16 }}>
          <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
        </div>
      </form>
      <p className="muted">Approvers can also use the one-tap link sent to them by email.</p>
    </div>
  );
}
