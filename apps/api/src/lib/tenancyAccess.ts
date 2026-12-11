import { prisma } from './prisma.ts';

/**
 * A tenancy can have several tenants (roommates). Every tenant of a tenancy, including the primary
 * `Tenancy.tenantId`, has a TenancyMember row (kept in sync by a database trigger), so access checks
 * go through membership instead of comparing `tenantId`.
 */
export function tenancyMemberWhere(userId: string) {
  return { members: { some: { userId } } };
}

export async function isTenancyMember(tenancyId: string, userId: string): Promise<boolean> {
  const row = await prisma.tenancyMember.findUnique({
    where: { tenancyId_userId: { tenancyId, userId } },
    select: { id: true },
  });
  return Boolean(row);
}
