import test from "node:test";
import assert from "node:assert/strict";
import { generateBracket, getChampion, getStandings, recordScore, scheduleMatch } from "./tournament.mjs";

const teams = (count) => Array.from({ length: count }, (_, index) => ({
  id: `team-${index + 1}`,
  name: `Team ${index + 1}`,
}));

function finishMatch(rounds, id, scoreA, scoreB) {
  recordScore(rounds, id, scoreA, scoreB);
}

test("generates rounds for a non-power-of-two field and advances byes", () => {
  const bracket = generateBracket(teams(5));
  assert.deepEqual(bracket.map((round) => round.length), [4, 2, 1]);
  assert.equal(bracket[0][0].status, "bye");
  assert.equal(bracket[0][0].winnerId, "team-1");
  assert.equal(bracket[0][1].teamA, "team-4");
  assert.equal(bracket[0][1].teamB, "team-5");
  assert.equal(bracket[1][0].teamA, "team-1");
  assert.equal(bracket[1][0].status, "waiting");
  assert.equal(bracket[1][1].teamA, "team-2");
  assert.equal(bracket[1][1].teamB, "team-3");
  assert.equal(bracket[1][1].status, "pending");
  assert.equal(bracket[2][0].status, "waiting");
});

test("pairs the highest seed with the lowest seed in the opening round", () => {
  const bracket = generateBracket(teams(4));
  assert.deepEqual(bracket[0].map(({ teamA, teamB }) => [teamA, teamB]), [
    ["team-1", "team-4"],
    ["team-2", "team-3"],
  ]);
});

test("rejects ties and invalid scores without changing match state", () => {
  const bracket = generateBracket(teams(2));
  assert.throws(() => recordScore(bracket, "r1-m1", 2, 2), /cannot end in a tie/);
  assert.throws(() => recordScore(bracket, "r1-m1", -1, 2), /whole numbers/);
  assert.equal(bracket[0][0].status, "pending");
});

test("advances winners through the final and calculates placements and score totals", () => {
  const entries = teams(4);
  const bracket = generateBracket(entries);
  finishMatch(bracket, "r1-m1", 4, 2);
  finishMatch(bracket, "r1-m2", 1, 3);
  assert.equal(bracket[1][0].teamA, "team-1");
  assert.equal(bracket[1][0].teamB, "team-3");
  finishMatch(bracket, "r2-m1", 5, 4);

  assert.equal(getChampion(entries, bracket).id, "team-1");
  const standings = getStandings(entries, bracket);
  assert.deepEqual(standings.map((row) => [row.teamId, row.rank]), [
    ["team-1", 1], ["team-3", 2], ["team-2", 3], ["team-4", 3],
  ]);
  assert.equal(standings.find((row) => row.teamId === "team-1").pointsFor, 9);
});

test("changing an earlier winner clears the downstream result and recalculates standings", () => {
  const bracket = generateBracket(teams(4));
  finishMatch(bracket, "r1-m1", 3, 1);
  finishMatch(bracket, "r1-m2", 2, 4);
  finishMatch(bracket, "r2-m1", 5, 2);
  finishMatch(bracket, "r1-m1", 0, 6);

  assert.equal(bracket[1][0].teamA, "team-4");
  assert.equal(bracket[1][0].status, "pending");
  assert.equal(bracket[1][0].scoreA, null);
  assert.equal(getChampion(teams(4), bracket), null);
});

test("saves schedules while validating the match slot", () => {
  const bracket = generateBracket(teams(2));
  scheduleMatch(bracket, "r1-m1", "2026-12-10T18:30", "Court A");
  assert.equal(bracket[0][0].venue, "Court A");
  assert.equal(bracket[0][0].scheduledAt, "2026-12-10T18:30");
  assert.throws(() => scheduleMatch(bracket, "missing", "", ""), /could not be found/);
});
