import { admin } from "better-auth/plugins/admin";
import { defaultAc, userAc } from "better-auth/plugins/admin/access";

export const adminPlugin = () =>
  admin({
    defaultRole: "USER",
    adminRoles: ["ADMIN"],
    roles: {
      ADMIN: defaultAc.newRole({ user: ["impersonate"], session: [] }),
      USER: userAc,
    },
  });
