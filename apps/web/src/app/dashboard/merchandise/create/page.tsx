import { redirect } from "next/navigation";

/**
 * The old all-in-one merchandise page. It's now the shop (/dashboard/merchandise); links that carried a
 * story keep it, so every product opens with that story chosen.
 */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const storyId = typeof params.storyId === "string" ? params.storyId : null;
  redirect(storyId ? `/dashboard/merchandise?storyId=${encodeURIComponent(storyId)}` : "/dashboard/merchandise");
}
