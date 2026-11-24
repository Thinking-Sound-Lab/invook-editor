// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Link, Outlet } from "@tanstack/react-router";

export function Shell() {
  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <header className="border-b border-neutral-200 bg-white">
        <nav className="mx-auto flex max-w-3xl items-center gap-6 px-6 py-4" aria-label="Main">
          <span className="text-lg font-semibold tracking-tight">Invook</span>
          <NavLink to="/" exact>
            Home
          </NavLink>
          <NavLink to="/cut">Cut</NavLink>
          <NavLink to="/profile">Profile</NavLink>
        </nav>
      </header>
      <Outlet />
    </div>
  );
}

function NavLink(props: {
  readonly to: "/" | "/cut" | "/profile";
  readonly exact?: boolean;
  readonly children: string;
}) {
  return (
    <Link
      to={props.to}
      activeOptions={{ exact: props.exact === true }}
      className="text-sm text-neutral-600"
      activeProps={{ className: "text-sm font-semibold text-neutral-900" }}
    >
      {props.children}
    </Link>
  );
}
