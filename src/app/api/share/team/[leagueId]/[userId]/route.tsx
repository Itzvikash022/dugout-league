import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { connectDb, cols } from "@/lib/db";
import { getUserFromToken, SESSION_COOKIE_NAME } from "@/server/auth";
import { getLeagueStandings } from "@/server/standingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ leagueId: string; userId: string }> }
) {
  const { leagueId, userId } = await context.params;
  await connectDb();
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = await getUserFromToken(token);
  if (!user) return new Response("Unauthorized", { status: 401 });

  const member = await cols().memberships.findOne({ leagueId, userId: user._id });
  if (!member) return new Response("Forbidden", { status: 403 });

  const target = await cols().memberships.findOne({ leagueId, userId });
  if (!target) return new Response("Team not found", { status: 404 });

  const data = await getLeagueStandings(leagueId);
  const team = data.standings.find((t) => t.userId === userId);
  const owned = data.players
    .filter((p) => p.ownerId === userId)
    .sort((a, b) => b.teamPoints - a.teamPoints)
    .slice(0, 6);
  const syncLabel = data.lastIngestedAt
    ? new Date(data.lastIngestedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : "Local / sample data";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#0B0F17",
          color: "#F1F5F9",
          padding: "52px",
          fontFamily: "sans-serif",
        }}
      >
        <span style={{ color: "#38BDF8", fontSize: 18, fontWeight: 700, letterSpacing: 2 }}>
          TEAM SUMMARY · RANK #{team?.rank ?? "-"}
        </span>
        <span style={{ fontSize: 54, fontWeight: 800, marginTop: 6 }}>{target.teamName}</span>
        <div style={{ display: "flex", gap: "20px", marginTop: "24px", marginBottom: "28px" }}>
          <div style={{ backgroundColor: "#131A26", borderRadius: 14, padding: "18px 28px", display: "flex", flexDirection: "column" }}>
            <span style={{ color: "#94A3B8", fontSize: 14 }}>TOTAL POINTS</span>
            <span style={{ color: "#FBBF24", fontSize: 38, fontWeight: 800 }}>{(team?.totalPoints ?? 0).toFixed(1)}</span>
          </div>
          <div style={{ backgroundColor: "#131A26", borderRadius: 14, padding: "18px 28px", display: "flex", flexDirection: "column" }}>
            <span style={{ color: "#94A3B8", fontSize: 14 }}>SQUAD</span>
            <span style={{ fontSize: 38, fontWeight: 800 }}>{target.squadCount}</span>
          </div>
          <div style={{ backgroundColor: "#131A26", borderRadius: 14, padding: "18px 28px", display: "flex", flexDirection: "column" }}>
            <span style={{ color: "#94A3B8", fontSize: 14 }}>PURSE LEFT</span>
            <span style={{ color: "#38BDF8", fontSize: 38, fontWeight: 800 }}>{target.budgetRemaining.toFixed(1)} Cr</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "10px", flex: 1 }}>
          {owned.map((p) => (
            <div
              key={p.playerId}
              style={{
                display: "flex",
                justifyContent: "space-between",
                backgroundColor: "#131A26",
                border: "1px solid #2D3B52",
                borderRadius: 12,
                padding: "14px 22px",
              }}
            >
              <span style={{ fontSize: 22, fontWeight: 700 }}>
                {p.name} ({p.franchise}) {p.isMain11 ? "· 2X" : ""}
              </span>
              <span style={{ fontSize: 24, fontWeight: 800, color: "#38BDF8" }}>{p.teamPoints.toFixed(1)} pts</span>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", color: "#94A3B8", fontSize: 16, marginTop: 18 }}>
          <span>Updated after the match</span>
          <span>Last sync: {syncLabel}</span>
        </div>
      </div>
    ),
    { width: 1080, height: 1080 }
  );
}
