import { describe, expect, it } from "vitest";
import {
  ageAt,
  betDaysLeft,
  canAddPerson,
  deathOutcome,
  canEditPerson,
  canSetBet,
  computeGame,
  canReview,
  clockIn,
  phaseOn,
  retroYear,
  todayIn,
  type Bet,
  type GameConfig,
  type Person,
} from "../src/engine/index.js";
import fixture from "./fixtures/excel-2026.json";

const config: GameConfig = { year: 2026, budget: fixture.budget };

describe("dates", () => {
  it("computes completed years like DATEDIF", () => {
    expect(ageAt("1933-12-23", "2026-01-15")).toBe(92);
    expect(ageAt("2000-01-15", "2026-01-15")).toBe(26);
    expect(ageAt("2000-01-16", "2026-01-15")).toBe(25);
    expect(ageAt("2000-02-29", "2026-02-28")).toBe(25);
  });

  it("counts the days left to bet during the launch phase", () => {
    expect(betDaysLeft(config, "2025-12-31")).toBeNull();
    expect(betDaysLeft(config, "2026-01-01")).toBe(15);
    expect(betDaysLeft(config, "2026-01-15")).toBe(1);
    expect(betDaysLeft(config, "2026-01-16")).toBeNull();
  });

  it("opens a game's review on December 31st at 23:59, and invites to it until January 31st", () => {
    expect(clockIn("Europe/Paris", new Date("2026-12-31T22:59:59Z"))).toBe("23:59");
    expect(retroYear("2026-12-31", "23:58")).toBeNull();
    expect(retroYear("2026-12-31", "23:59")).toBe(2026);
    expect(retroYear("2027-01-31", "12:00")).toBe(2026);
    expect(retroYear("2027-02-01", "00:00")).toBeNull();
    expect(canReview(2026, "2026-12-31", "23:00")).toBe(false);
    expect(canReview(2026, "2026-12-31", "23:59")).toBe(true);
    expect(canReview(2025, "2026-06-01", "12:00")).toBe(true);
  });

  it("splits the year into phases", () => {
    expect(phaseOn(config, "2025-12-31")).toBe("before");
    expect(phaseOn(config, "2026-01-01")).toBe("launch");
    expect(phaseOn(config, "2026-01-15")).toBe("launch");
    expect(phaseOn(config, "2026-01-16")).toBe("running");
    expect(phaseOn(config, "2026-12-31")).toBe("running");
    expect(phaseOn(config, "2027-01-01")).toBe("over");
  });

  it("gives today's date in a time zone", () => {
    const lateUtc = new Date("2026-01-15T23:30:00Z");
    expect(todayIn("UTC", lateUtc)).toBe("2026-01-15");
    expect(todayIn("Europe/Paris", lateUtc)).toBe("2026-01-16");
  });
});

describe("scoring reproduces the 2026 spreadsheet", () => {
  const people: Person[] = fixture.people.map((p) => ({
    id: p.name,
    name: p.name,
    birthDate: p.birth,
    deathDate: p.death,
  }));
  const bets: Bet[] = fixture.bets.map((b) => ({
    playerId: b.player,
    personId: b.person,
    stake: b.stake,
  }));
  const playerIds = fixture.expected.map((e) => e.player);
  const game = computeGame(config, people, playerIds, bets);

  it("has no duplicate bet per player and person", () => {
    const keys = bets.map((b) => `${b.playerId}|${b.personId}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("matches age, NecroScore and odds of every person", () => {
    for (const p of fixture.people) {
      const s = game.peopleStats.get(p.name)!;
      // Spreadsheet quirk: COUNTA of an empty FILTER is 1, so a person nobody bet on
      // shows odds = playerCount there. The app uses 0; it has no effect on gains.
      if (s.betCount === 0) {
        expect(s.odds).toBe(0);
        continue;
      }
      expect({ name: p.name, age: s.age, necroScore: s.necroScore, odds: s.odds }).toEqual({
        name: p.name,
        age: p.age,
        necroScore: p.necroScore,
        odds: expect.closeTo(p.odds, 6),
      });
    }
  });

  it("matches value and gain of every bet", () => {
    fixture.bets.forEach((expected, i) => {
      const r = game.betResults[i]!;
      expect(r.value).toBeCloseTo(expected.value, 6);
      expect(r.gain).toBeCloseTo(expected.gain, 6);
    });
  });

  // Spreadsheet quirk: the NecroScore total also sums unticked rows ("Sel" = FALSE),
  // while the bet count ignores them. Joueur 4 has two unticked rows (25 + 13).
  const untickedNecroScores: Record<string, number> = { "Joueur 4": 38 };

  it("matches the summary of every player", () => {
    for (const e of fixture.expected) {
      const s = game.playerStats.find((p) => p.playerId === e.player)!;
      const quirk = untickedNecroScores[e.player] ?? 0;
      expect(s.gains).toBeCloseTo(e.gains, 6);
      expect(s.stake).toBe(e.stake);
      expect(s.available).toBe(e.available);
      expect(s.betCount).toBe(e.betCount);
      expect(s.avgStake).toBeCloseTo(e.avgStake, 6);
      expect(s.necroScores).toBe(e.necroScores - quirk);
      expect(s.avgNecroScore).toBeCloseTo((e.necroScores - quirk) / e.betCount, 6);
    }
  });

  it("ranks players by gains", () => {
    expect(game.ranking.map((s) => s.playerId)).toEqual([
      "Joueur 1",
      "Joueur 5",
      "Joueur 3",
      "Joueur 2",
      "Joueur 4",
    ]);
    expect(game.ranking[0]!.gains).toBe(977.5);
  });
});

describe("rules", () => {
  const alive: Person = { id: "a", name: "A", birthDate: "1930-01-01" };
  const deadInLaunch: Person = { id: "d", name: "D", birthDate: "1930-01-01", deathDate: "2026-01-05" };
  const deadBefore: Person = { id: "o", name: "O", birthDate: "1930-01-01", deathDate: "2025-11-01" };
  const launch = "2026-01-10";

  it("allows adding and editing people until January 15th, also before the game starts", () => {
    expect(canAddPerson(config, launch, alive)).toEqual({ ok: true });
    expect(canAddPerson(config, "2025-12-02", alive)).toEqual({ ok: true });
    expect(canSetBet(config, "2025-12-02", alive, [], 3)).toEqual({ ok: true });
    expect(canAddPerson(config, "2026-01-16", alive)).toEqual({ ok: false, error: "not_in_launch_phase" });
    expect(canAddPerson(config, launch, deadBefore)).toEqual({ ok: false, error: "person_died_before_game" });
    expect(canEditPerson(config, launch, alive)).toEqual({ ok: true });
    expect(canEditPerson(config, launch, deadInLaunch)).toEqual({ ok: false, error: "person_died" });
  });

  it("enforces the budget, counting the existing bet on the same person once", () => {
    const mine: Bet[] = [
      { playerId: "p", personId: "x", stake: 15 },
      { playerId: "p", personId: "a", stake: 2 },
    ];
    expect(canSetBet(config, launch, alive, mine, 5)).toEqual({ ok: true });
    expect(canSetBet(config, launch, alive, mine, 6)).toEqual({ ok: false, error: "over_budget" });
    expect(canSetBet(config, launch, alive, mine, 0)).toEqual({ ok: true });
    expect(canSetBet(config, launch, alive, mine, 1.5)).toEqual({ ok: false, error: "invalid_stake" });
  });

  it("locks bets on people who died during launch, and after launch", () => {
    expect(canSetBet(config, launch, deadInLaunch, [], 1)).toEqual({ ok: false, error: "person_died" });
    expect(canSetBet(config, "2026-02-01", alive, [], 1)).toEqual({ ok: false, error: "not_in_launch_phase" });
  });

  it("pays out bets on people who died during launch", () => {
    const game = computeGame(config, [alive, deadInLaunch], ["p"], [{ playerId: "p", personId: "d", stake: 2 }]);
    expect(game.playerStats[0]!.gains).toBe(2 * 1 * 1);
  });

  it("tells what a death does to a game: pays during its year, removes the person before it", () => {
    expect(deathOutcome(config, "2025-12-31")).toBe("voids");
    expect(deathOutcome(config, "2026-01-01")).toBe("pays");
    expect(deathOutcome(config, "2026-12-31")).toBe("pays");
    expect(deathOutcome(config, "2027-01-01")).toBe("outside");
  });
});
