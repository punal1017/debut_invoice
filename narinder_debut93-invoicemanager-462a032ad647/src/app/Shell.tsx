"use client";

import { usePathname } from "next/navigation";
import { useState, useEffect, type ReactNode } from "react";
import { doLogout } from "@/app/actions";
import { Icon } from "@/app/Icon";

type NavItem = { href: string; label: string; icon: string; count?: number };

export function Shell({
  user,
  pendingApprovals,
  children,
}: {
  user: { name: string; role: string; email: string } | null;
  pendingApprovals: number;
  children: ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  // Close the mobile drawer whenever the route changes.
  useEffect(() => { setOpen(false); }, [path]);

  if (!user) {
    // Unauthenticated (login page) — no shell chrome.
    return <div className="content" style={{ maxWidth: 460, margin: "0 auto" }}>{children}</div>;
  }

  const role = user.role;
  const canUpload = ["SUBMITTER", "HR", "ADMIN", "APPROVER"].includes(role);
  const canSeeAll = ["HR", "ADMIN"].includes(role);
  const canApprove = ["APPROVER", "ADMIN"].includes(role);

  const primary: NavItem[] = [];
  if (canSeeAll) primary.push({ href: "/", label: "Dashboard", icon: "home" });
  if (canUpload) primary.push({ href: "/upload", label: "Upload", icon: "upload" });
  if (canUpload && !canSeeAll) primary.push({ href: "/my", label: "My Invoices", icon: "invoices" });

  const accounts: NavItem[] = [];
  if (canSeeAll) accounts.push({ href: "/records", label: "Invoices", icon: "invoices" });
  if (canApprove) accounts.push({ href: "/approvals", label: "Approvals", icon: "approvals", count: pendingApprovals });
  if (canSeeAll) accounts.push({ href: "/payments", label: "Payments", icon: "payments" });
  if (canUpload) accounts.push({ href: "/vendors", label: "Vendors", icon: "vendors" });
  if (canSeeAll) accounts.push({ href: "/statements", label: "Statements", icon: "payments" });
  if (canSeeAll) accounts.push({ href: "/ledger", label: "Ledger", icon: "reports" });
  if (canSeeAll) accounts.push({ href: "/reports", label: "Reports", icon: "reports" });
  if (canSeeAll) accounts.push({ href: "/settings", label: "Settings", icon: "settings" });

  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  const NavLink = ({ item }: { item: NavItem }) => {
    const active = isActive(item.href);
    return (
      <a className={`nav-item${active ? " active" : ""}`} href={item.href} aria-current={active ? "page" : undefined}>
        <span className="ic"><Icon name={item.icon} /></span>
        {item.label}
        {item.count ? <span className="count">{item.count}</span> : null}
      </a>
    );
  };

  return (
    <div className="app">
      {open && <div className="backdrop" onClick={() => setOpen(false)} />}
      <aside className={`sidebar${open ? " open" : ""}`}>
        <div className="brand"><span className="logo">₹</span> Debut Accounts</div>
        {primary.map((i) => <NavLink key={i.href} item={i} />)}
        {accounts.length > 0 && <div className="nav-label">Accounts</div>}
        {accounts.map((i) => <NavLink key={i.href} item={i} />)}
        <div className="help">
          <div className="t">Need help?</div>
          <div className="s">Reach the internal ops team.</div>
          <a className="btn secondary" href="mailto:it@debutinfotech.com" style={{ width: "100%", justifyContent: "center" }}>Contact support</a>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="menu-btn ghost" type="button" onClick={() => setOpen(true)} aria-label="Open menu">☰</button>
          <div className="search">
            <span className="ic"><Icon name="search" size={17} /></span>
            <input placeholder="Search invoices, vendors, documents…" />
          </div>
          <div className="spacer" />
          <span className="bell"><Icon name="bell" size={20} /></span>
          <div className="user">
            <span className="av">{user.name.slice(0, 1).toUpperCase()}</span>
            <a href="/account" style={{ color: "inherit", textDecoration: "none" }}>
              <div className="nm">{user.name}</div>
              <div className="rl">{role === "ADMIN" ? "Finance Admin" : role.charAt(0) + role.slice(1).toLowerCase()}</div>
            </a>
            <a className="btn ghost" href="/account" style={{ padding: "6px 10px", fontSize: 12 }}>Account</a>
            <form action={doLogout} style={{ margin: 0 }}>
              <button className="ghost" type="submit" style={{ padding: "6px 10px", fontSize: 12 }}>Sign out</button>
            </form>
          </div>
        </header>
        <div className="content">{children}</div>
      </div>
    </div>
  );
}
