export type Channel = "web" | "rest" | "mcp";

export type Permission = "read" | "read+write";

export type Actor = {
  userId: string;
  role: "user" | "admin";
  apiKeyId: string | null;
  permission: Permission;
  channel: Channel;
};

export type Page<T> = { items: T[]; nextCursor: string | null };
