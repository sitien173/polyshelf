"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { setUserRoleAction } from "@/app/(site)/admin/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  banned: boolean;
};

export function UsersTable({
  users,
  currentUserId,
}: {
  users: AdminUser[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function setRole(target: AdminUser, role: "user" | "admin") {
    const result = await setUserRoleAction(target.id, role);
    setError(result.ok ? null : result.message);
    if (result.ok) router.refresh();
  }

  if (users.length === 0) {
    return <p className="text-sm text-muted-foreground">No users found.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Name
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Email
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Role
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t">
                <td className="px-3 py-2">{u.name}</td>
                <td className="px-3 py-2">{u.email}</td>
                <td className="px-3 py-2">
                  <Badge variant="secondary">{u.role}</Badge>
                  {u.banned ? (
                    <Badge variant="secondary" className="ml-1">
                      banned
                    </Badge>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  <div className="flex justify-end">
                    {u.role === "admin" ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={u.id === currentUserId}
                        aria-label={`Make ${u.email} a user`}
                        onClick={() => setRole(u, "user")}
                      >
                        Make user
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Make ${u.email} an admin`}
                        onClick={() => setRole(u, "admin")}
                      >
                        Make admin
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
