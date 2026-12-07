import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

export async function logActivity(orgId: string, actor: string, action: string, detail?: string) {
  await prisma.activity.create({ data: { orgId, actor, action, detail } });
}
