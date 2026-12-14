import { handleIngest } from "@/server/ingest/garmin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return handleIngest(request);
}
