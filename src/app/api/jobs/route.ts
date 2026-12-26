import { jobs } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

const valid = (s: string) =>
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s);
export async function POST(req: Request) {
  const { id, state, frame, total } = await req.json();
  if (
    !valid(id) ||
    ![
      "Analyzing",
      "Processing",
      "Completed",
      "Cancelled",
      "Failed",
      "Paused",
      "Verifying",
    ].includes(state) ||
    ![frame, total].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647,
    )
  )
    return new Response(null, { status: 400 });
  const { db } = await import("@/db");
  const values = { id, state, frame, total, updated: new Date() };
  await db
    .insert(jobs)
    .values(values)
    .onConflictDoUpdate({ target: jobs.id, set: values });
  return Response.json(values);
}
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!valid(id)) return new Response(null, { status: 400 });
  const { db } = await import("@/db");
  return Response.json(
    (await db.select().from(jobs).where(eq(jobs.id, id)))[0] || null,
  );
}
export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "";
  if (valid(id)) {
    const { db } = await import("@/db");
    await db.delete(jobs).where(eq(jobs.id, id));
  }
  return new Response(null, { status: 204 });
}
