export const ROLES = {
  CITIZEN: 'citizen',
  ORGANIZATION_ADMIN: 'organization_admin',
  MODERATOR: 'moderator',
  DEPARTMENT_ADMIN: 'department_admin',
  PLATFORM_SUPER_ADMIN: 'platform_super_admin',
};

const ROLE_META = {
  [ROLES.CITIZEN]: {
    label: 'Citizen',
    homePath: '/citizen',
    description: 'Submit civic issues, track status milestones, and review resolutions.',
  },
  [ROLES.ORGANIZATION_ADMIN]: {
    label: 'Organization Admin',
    homePath: '/admin/org',
    description: 'Manage organization departments, categories, staff invites, and issue queues.',
  },
  [ROLES.MODERATOR]: {
    label: 'Moderator',
    homePath: '/admin/moderator',
    description: 'Triage incoming reports, assign departments, link duplicates, and review reopens.',
  },
  [ROLES.DEPARTMENT_ADMIN]: {
    label: 'Department Admin',
    homePath: '/admin/department',
    description: 'Manage issues assigned to your department and upload resolution proof.',
  },
  [ROLES.PLATFORM_SUPER_ADMIN]: {
    label: 'Platform Super Admin',
    homePath: '/platform',
    description: 'Create organizations, manage global categories, and onboard org admins.',
  },
};

export function getRoleLabel(role) {
  return ROLE_META[role]?.label || role;
}

export function getRoleHomePath(role) {
  return ROLE_META[role]?.homePath || '/unauthorized';
}

export function getRoleDescription(role) {
  return ROLE_META[role]?.description || '';
}

export function formatMembershipScope(membership) {
  if (!membership) return '';
  if (membership.department_name && membership.organization_name) {
    return `${membership.department_name} (${membership.organization_name})`;
  }
  if (membership.organization_name) {
    return membership.organization_name;
  }
  return 'Platform';
}

export function membershipHasPermission(membership, permission) {
  if (!membership || !membership.is_active || !Array.isArray(membership.permissions)) {
    return false;
  }
  return membership.permissions.includes(permission);
}

export function membershipHasAllPermissions(membership, permissions = []) {
  return permissions.every((perm) => membershipHasPermission(membership, perm));
}

export function membershipHasAnyPermission(membership, permissions = []) {
  if (!permissions.length) return true;
  return permissions.some((perm) => membershipHasPermission(membership, perm));
}

const ROUTE_ACCESS_RULES = [
  { pattern: /^\/$/, isPublic: true },
  { pattern: /^\/map$/, isPublic: true },
  {
    pattern: /^\/citizen$/,
    allowedRoles: [ROLES.CITIZEN],
    requiredPermissions: ['issue:view_own'],
  },
  {
    pattern: /^\/citizen\/issues\/new$/,
    allowedRoles: [ROLES.CITIZEN],
    requiredPermissions: ['issue:view_own', 'issue:create'],
  },
  {
    pattern: /^\/citizen\/issues\/[^/]+$/,
    allowedRoles: [ROLES.CITIZEN],
    requiredPermissions: ['issue:view_own'],
  },
  {
    pattern: /^\/admin\/org$/,
    allowedRoles: [ROLES.ORGANIZATION_ADMIN],
    requiredPermissions: ['issue:view_org'],
  },
  {
    pattern: /^\/admin\/org\/issues\/[^/]+$/,
    allowedRoles: [ROLES.ORGANIZATION_ADMIN],
    requiredPermissions: ['issue:view_org'],
  },
  {
    pattern: /^\/admin\/org\/departments$/,
    allowedRoles: [ROLES.ORGANIZATION_ADMIN],
    anyPermissions: ['dept:manage', 'issue:view_org'],
  },
  {
    pattern: /^\/admin\/org\/categories$/,
    allowedRoles: [ROLES.ORGANIZATION_ADMIN],
    requiredPermissions: ['category:manage_org'],
  },
  {
    pattern: /^\/admin\/org\/invites$/,
    allowedRoles: [ROLES.ORGANIZATION_ADMIN],
    requiredPermissions: ['invite:create_org_staff'],
  },
  {
    pattern: /^\/admin\/moderator$/,
    allowedRoles: [ROLES.MODERATOR],
    requiredPermissions: ['issue:view_org', 'issue:triage'],
  },
  {
    pattern: /^\/admin\/moderator\/issues\/[^/]+$/,
    allowedRoles: [ROLES.MODERATOR],
    requiredPermissions: ['issue:view_org', 'issue:triage'],
  },
  {
    pattern: /^\/admin\/department$/,
    allowedRoles: [ROLES.DEPARTMENT_ADMIN],
    requiredPermissions: ['issue:view_dept'],
  },
  {
    pattern: /^\/admin\/department\/issues\/[^/]+$/,
    allowedRoles: [ROLES.DEPARTMENT_ADMIN],
    requiredPermissions: ['issue:view_dept'],
  },
  {
    pattern: /^\/admin\/reopen-requests$/,
    allowedRoles: [ROLES.ORGANIZATION_ADMIN, ROLES.MODERATOR],
    requiredPermissions: ['issue:review_reopen'],
  },
  {
    pattern: /^\/platform$/,
    allowedRoles: [ROLES.PLATFORM_SUPER_ADMIN],
    anyPermissions: ['org:create', 'org:manage', 'category:manage_global', 'invite:create_org_admin'],
  },
  {
    pattern: /^\/platform\/organizations$/,
    allowedRoles: [ROLES.PLATFORM_SUPER_ADMIN],
    anyPermissions: ['org:manage', 'org:create'],
  },
  {
    pattern: /^\/platform\/categories$/,
    allowedRoles: [ROLES.PLATFORM_SUPER_ADMIN],
    requiredPermissions: ['category:manage_global'],
  },
  {
    pattern: /^\/platform\/invites$/,
    allowedRoles: [ROLES.PLATFORM_SUPER_ADMIN],
    requiredPermissions: ['invite:create_org_admin'],
  },
];

/**
 * Validate whether an active membership satisfies the role and server-returned
 * permissions required for a route path before redirecting after login.
 */
export function canMembershipAccessPath(membership, pathname) {
  if (!pathname || typeof pathname !== 'string') return false;
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const rule = ROUTE_ACCESS_RULES.find((entry) => entry.pattern.test(normalizedPath));
  if (!rule) return false;
  if (rule.isPublic) return true;
  if (!membership || !membership.is_active) return false;
  if (rule.allowedRoles && !rule.allowedRoles.includes(membership.role)) {
    return false;
  }
  if (
    rule.requiredPermissions &&
    !membershipHasAllPermissions(membership, rule.requiredPermissions)
  ) {
    return false;
  }
  if (rule.anyPermissions && !membershipHasAnyPermission(membership, rule.anyPermissions)) {
    return false;
  }
  return true;
}
