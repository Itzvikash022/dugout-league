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
  const champ = data.standings[0];
  const mvp = [...data.players].sort((a, b) => b.basePoints - a.basePoints)[0];
  const owned = data.players.filter((p) => p.ownerId && (p.price ?? 0) > 0);
  const bargain = [...owned].sort((a, b) => b.pointsPerCr - a.pointsPerCr)[0];
  const regret = data.unownedPlayers[0];
  const syncLabel = data.lastIngestedAt
    ? new Date(data.lastIngestedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : "Local / sample data";

  const cards = [
    { label: "CHAMPION", val: champ?.teamName ?? "TBD", sub: champ ? `${champ.totalPoints.toFixed(1)} pts` : "" },
    { label: "SEASON MVP", val: mvp?.name ?? "TBD", sub: mvp ? `${mvp.basePoints.toFixed(1)} base pts` : "" },
    { label: "BEST BARGAIN", val: bargain?.name ?? "TBD", sub: bargain ? `${bargain.pointsPerCr.toFixed(1)} pts/Cr` : "" },
    { label: "TOP UNOWNED REGRET", val: regret?.name ?? "None", sub: regret ? `${regret.basePoints.toFixed(1)} pts` : "" },
  ];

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
          padding: "56px",
          fontFamily: "sans-serif",
        }}
      >
        <span style={{ color: "#FBBF24", fontSize: 18, fontWeight: 700, letterSpacing: 2 }}>
          SEASON RECAP
        </span>
        <span style={{ fontSize: 54, fontWeight: 800, marginTop: 6, marginBottom: 32 }}>{league.name}</span>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "20px", flex: 1 }}>
          {cards.map((c) => (
            <div
              key={c.label}
              style={{
                width: "48%",
                backgroundColor: "#131A26",
                border: "1px solid #2D3B52",
                borderRadius: 18,
                padding: "28px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
              }}
            >
              <span style={{ color: "#94A3B8", fontSize: 16, fontWeight: 700 }}>{c.label}</span>
              <span style={{ color: "#FBBF24", fontSize: 38, fontWeight: 800, marginTop: 8 }}>{c.val}</span>
              <span style={{ color: "#38BDF8", fontSize: 22, marginTop: 6 }}>{c.sub}</span>
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", color: "#94A3B8", fontSize: 16, marginTop: 24 }}>
          <span>Updated after the match</span>
          <span>Last sync: {syncLabel}</span>
        </div>
      </div>
    ),
    { width: 1080, height: 1080 }
  );
}
