import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { connectDb, cols } from "@/lib/db";
import { getUserFromToken, SESSION_COOKIE_NAME } from "@/server/auth";
import { getLeagueStandings } from "@/server/standingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ leagueId: string }> }
) {
  const { leagueId } = await context.params;
  await connectDb();
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = await getUserFromToken(token);
  if (!user) return new Response("Unauthorized", { status: 401 });

  const member = await cols().memberships.findOne({ leagueId, userId: user._id });
  if (!member) return new Response("Forbidden", { status: 403 });

  const league = await cols().leagues.findOne({ _id: leagueId });
  if (!league) return new Response("Not found", { status: 404 });

  const data = await getLeagueStandings(leagueId);
  const top = data.standings.slice(0, 8);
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
          padding: "48px 56px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "28px" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ color: "#FF4D4D", fontSize: 18, fontWeight: 700, letterSpacing: 2 }}>
              DUGOUT LEAGUE · STANDINGS
            </span>
            <span style={{ fontSize: 48, fontWeight: 800, marginTop: 4 }}>{league.name}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", color: "#94A3B8", fontSize: 16 }}>
            <span>Updated after the match</span>
            <span>Last sync: {syncLabel}</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "10px", flex: 1 }}>
          {top.map((t) => (
            <div
              key={t.userId}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                backgroundColor: "#131A26",
                border: t.rank === 1 ? "2px solid #FBBF24" : "1px solid #2D3B52",
                borderRadius: "14px",
                padding: "14px 24px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                <span style={{ fontSize: 24, fontWeight: 800, color: t.rank === 1 ? "#FBBF24" : "#94A3B8", width: 48 }}>
                  #{t.rank}
                </span>
                <span style={{ fontSize: 24, fontWeight: 700 }}>{t.teamName}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "24px" }}>
                <span style={{ fontSize: 18, color: "#38BDF8" }}>+{t.lastMatchPoints.toFixed(1)} last</span>
                <span style={{ fontSize: 28, fontWeight: 800, color: "#F1F5F9" }}>
                  {t.totalPoints.toFixed(1)} pts
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    ),
    { width: 1080, height: 1080 }
  );
}
