import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { parseCricsheetMatch, type CricsheetMatchJson } from "../ingest/parser";

describe("Cricsheet Parser", () => {
  it("handles wides, no-balls, duck, maiden over, run-out (no bowler credit), substitute catcher, Impact Player, super over", () => {
    const sample: CricsheetMatchJson = {
      info: {
        season: "2026",
        dates: ["2026-04-10"],
        venue: "Chinnaswamy",
        teams: ["Royal Challengers Bengaluru", "Chennai Super Kings"],
        outcome: { winner: "Royal Challengers Bengaluru" },
        players: {
          "Royal Challengers Bengaluru": ["Virat Kohli"],
          "Chennai Super Kings": ["MS Dhoni", "Ravindra Jadeja"],
        },
        registry: {
          people: {
            "Virat Kohli": "id_vk",
            "MS Dhoni": "id_msd",
            "Ravindra Jadeja": "id_rj",
            "Impact Sub": "id_imp",
          },
        },
      },
      innings: [
        {
          team: "Royal Challengers Bengaluru",
          overs: [
            {
              over: 0,
              deliveries: [
                // 6 legal dot balls by Jadeja = maiden over!
                { batter: "Virat Kohli", bowler: "Ravindra Jadeja", runs: { batter: 0, extras: 0, total: 0 } },
                { batter: "Virat Kohli", bowler: "Ravindra Jadeja", runs: { batter: 0, extras: 0, total: 0 } },
                { batter: "Virat Kohli", bowler: "Ravindra Jadeja", runs: { batter: 0, extras: 0, total: 0 } },
                { batter: "Virat Kohli", bowler: "Ravindra Jadeja", runs: { batter: 0, extras: 0, total: 0 } },
                { batter: "Virat Kohli", bowler: "Ravindra Jadeja", runs: { batter: 0, extras: 0, total: 0 } },
                {
                  batter: "Virat Kohli",
                  bowler: "Ravindra Jadeja",
                  runs: { batter: 0, extras: 0, total: 0 },
                  wickets: [{ player_out: "Virat Kohli", kind: "run out", fielders: [{ name: "MS Dhoni" }] }],
                },
              ],
            },
            {
              over: 1,
              deliveries: [
                { batter: "Impact Sub", bowler: "Ravindra Jadeja", runs: { batter: 0, extras: 1, total: 1 }, extras: { wides: 1 } },
                { batter: "Impact Sub", bowler: "Ravindra Jadeja", runs: { batter: 4, extras: 1, total: 5 }, extras: { noballs: 1 } },
                {
                  batter: "Impact Sub",
                  bowler: "Ravindra Jadeja",
                  runs: { batter: 0, extras: 0, total: 0 },
                  wickets: [{ player_out: "Impact Sub", kind: "caught", fielders: [{ name: "Sub Guy", substitute: true }] }],
                },
              ],
            },
          ],
        },
        {
          team: "Chennai Super Kings",
          super_over: true,
          overs: [
            {
              over: 0,
              deliveries: [{ batter: "MS Dhoni", bowler: "Virat Kohli", runs: { batter: 6, extras: 0, total: 6 } }],
            },
          ],
        },
      ],
    };

    const parsed = parseCricsheetMatch("m_test", sample, JSON.stringify(sample));
    expect(parsed.match.teams).toEqual(["RCB", "CSK"]);

    const vk = parsed.stats.find((s) => s.cricsheetPlayerId === "id_vk" && !s.isSuperOver)!;
    expect(vk.duck).toBe(true);
    expect(vk.dismissed).toBe(true);

    const rj = parsed.stats.find((s) => s.cricsheetPlayerId === "id_rj" && !s.isSuperOver)!;
    expect(rj.maidens).toBe(1);
    expect(rj.wickets).toBe(1); // caught only, NOT run out
    expect(rj.wides).toBe(1);
    expect(rj.noBalls).toBe(1);

    const imp = parsed.stats.find((s) => s.cricsheetPlayerId === "id_imp" && !s.isSuperOver)!;
    expect(imp.played).toBe(true);
    expect(imp.runs).toBe(4);
    expect(imp.balls).toBe(2); // wide does not count as ball faced

    const subCatcher = parsed.stats.find((s) => s.name === "Sub Guy");
    expect(subCatcher).toBeUndefined();

    const superOverEntry = parsed.stats.find((s) => s.isSuperOver && s.cricsheetPlayerId === "id_msd")!;
    expect(superOverEntry.runs).toBe(6);
  });

  it("parses real Cricsheet super-over fixture 1529281 (KKR vs LSG) keeping regular and super-over stats separate", () => {
    const fixturePath = path.resolve(__dirname, "fixtures/match_1529281.json");
    const raw = fs.readFileSync(fixturePath, "utf8");
    const json = JSON.parse(raw) as CricsheetMatchJson;
    const parsed = parseCricsheetMatch("1529281", json, raw);

    expect(parsed.match.teams).toEqual(["KKR", "LSG"]);
    expect(parsed.match.outcome.result).toBe("tie");
    expect(parsed.match.outcome.eliminator).toBe("KKR");

    const regStats = parsed.stats.filter((s) => !s.isSuperOver);
    const soStats = parsed.stats.filter((s) => s.isSuperOver);
    expect(soStats.length).toBeGreaterThan(0);

    // RR Pant has separate regular and super-over rows
    const pantReg = regStats.find((s) => s.name === "RR Pant")!;
    const pantSo = soStats.find((s) => s.name === "RR Pant")!;
    expect(pantReg.runs).toBe(42);
    expect(pantReg.balls).toBe(38);
    expect(pantSo.runs).toBe(1);

    // A Raghuvanshi obstructing the field => dismissed=true, NOT credited to bowler
    const totalDismissed = regStats.filter((s) => s.dismissed).length;
    const totalBowlerWkts = regStats.reduce((sum, s) => sum + s.wickets, 0);
    expect(totalDismissed).toBe(15);
    expect(totalBowlerWkts).toBe(14);
  });
});
