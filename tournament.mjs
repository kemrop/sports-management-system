const RESOLVED_STATUSES = new Set(["completed", "bye", "dormant"]);

function nextPowerOfTwo(value) {
  let capacity = 1;
  while (capacity < value) capacity *= 2;
  return capacity;
}

function seededPositions(size) {
  let positions = [1, 2];
  while (positions.length < size) {
    const nextSize = positions.length * 2;
    positions = positions.flatMap((seed) => [seed, nextSize + 1 - seed]);
  }
  return positions;
}

function validateTeams(teams) {
  if (!Array.isArray(teams) || teams.length < 2) {
    throw new Error("Register at least two teams to generate a bracket.");
  }
  if (teams.some((team) => !team.id || !team.name?.trim())) {
    throw new Error("Every team needs an ID and a name.");
  }
  if (new Set(teams.map((team) => team.id)).size !== teams.length) {
    throw new Error("Team IDs must be unique.");
  }
}

function createMatch(roundIndex, matchIndex, teamA = null, teamB = null) {
  return {
    id: `r${roundIndex + 1}-m${matchIndex + 1}`,
    roundIndex,
    matchIndex,
    teamA,
    teamB,
    scoreA: null,
    scoreB: null,
    winnerId: null,
    status: "waiting",
    scheduledAt: "",
    venue: "",
  };
}

function isValidCompletedMatch(match) {
  return match.status === "completed"
    && match.scoreA !== null
    && match.scoreB !== null
    && match.scoreA !== match.scoreB
    && [match.teamA, match.teamB].includes(match.winnerId)
    && match.winnerId === (match.scoreA > match.scoreB ? match.teamA : match.teamB);
}

export function generateBracket(teams) {
  validateTeams(teams);
  const capacity = nextPowerOfTwo(teams.length);
  const slots = seededPositions(capacity).map((seed) => teams[seed - 1]?.id ?? null);
  const rounds = [];
  let matchCount = slots.length / 2;
  let roundIndex = 0;

  while (matchCount >= 1) {
    rounds.push(Array.from({ length: matchCount }, (_, matchIndex) => createMatch(roundIndex, matchIndex)));
    if (matchCount === 1) break;
    matchCount /= 2;
    roundIndex += 1;
  }

  rounds[0].forEach((match, index) => {
    match.teamA = slots[index * 2];
    match.teamB = slots[index * 2 + 1];
  });
  reconcileBracket(rounds);
  return rounds;
}

export function reconcileBracket(rounds) {
  for (let roundIndex = 0; roundIndex < rounds.length; roundIndex += 1) {
    for (const match of rounds[roundIndex]) {
      const previous = { teamA: match.teamA, teamB: match.teamB };

      if (roundIndex > 0) {
        const feeders = rounds[roundIndex - 1];
        const feederA = feeders[match.matchIndex * 2];
        const feederB = feeders[match.matchIndex * 2 + 1];
        match.teamA = feederA?.winnerId ?? null;
        match.teamB = feederB?.winnerId ?? null;
        const participantsChanged = previous.teamA !== match.teamA || previous.teamB !== match.teamB;
        if (participantsChanged) {
          match.scoreA = null;
          match.scoreB = null;
          match.winnerId = null;
          match.status = "waiting";
        }

        if (!RESOLVED_STATUSES.has(feederA?.status) || !RESOLVED_STATUSES.has(feederB?.status)) {
          match.status = "waiting";
          continue;
        }
      }

      if (match.teamA && match.teamB) {
        if (isValidCompletedMatch(match)) continue;
        match.status = "pending";
        match.winnerId = null;
      } else if (match.teamA || match.teamB) {
        match.status = "bye";
        match.winnerId = match.teamA ?? match.teamB;
        match.scoreA = null;
        match.scoreB = null;
      } else {
        match.status = "dormant";
        match.winnerId = null;
        match.scoreA = null;
        match.scoreB = null;
      }
    }
  }
  return rounds;
}

export function recordScore(rounds, matchId, scoreA, scoreB) {
  const match = rounds.flat().find((item) => item.id === matchId);
  if (!match) throw new Error("That match could not be found.");
  if (match.status !== "pending" && match.status !== "completed") {
    throw new Error("Scores can only be recorded when both teams are known.");
  }
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0) {
    throw new Error("Scores must be whole numbers greater than or equal to zero.");
  }
  if (scoreA === scoreB) throw new Error("A match cannot end in a tie.");

  match.scoreA = scoreA;
  match.scoreB = scoreB;
  match.winnerId = scoreA > scoreB ? match.teamA : match.teamB;
  match.status = "completed";
  reconcileBracket(rounds);
  return match;
}

export function scheduleMatch(rounds, matchId, scheduledAt, venue) {
  const match = rounds.flat().find((item) => item.id === matchId);
  if (!match) throw new Error("That match could not be found.");
  if (match.status === "bye" || match.status === "dormant") {
    throw new Error("This bracket slot does not need a match schedule.");
  }
  if (scheduledAt && Number.isNaN(Date.parse(scheduledAt))) {
    throw new Error("Choose a valid date and time.");
  }
  match.scheduledAt = scheduledAt;
  match.venue = venue.trim();
  return match;
}

export function getStandings(teams, rounds) {
  const rows = teams.map((team, seed) => ({
    teamId: team.id,
    teamName: team.name,
    seed: seed + 1,
    played: 0,
    wins: 0,
    losses: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    rank: null,
  }));
  const byId = new Map(rows.map((row) => [row.teamId, row]));
  const totalRounds = rounds.length;

  for (const round of rounds) {
    for (const match of round) {
      if (match.status !== "completed") continue;
      const teamA = byId.get(match.teamA);
      const teamB = byId.get(match.teamB);
      if (!teamA || !teamB) continue;

      teamA.played += 1;
      teamB.played += 1;
      teamA.pointsFor += match.scoreA;
      teamA.pointsAgainst += match.scoreB;
      teamB.pointsFor += match.scoreB;
      teamB.pointsAgainst += match.scoreA;
      const winner = match.winnerId === teamA.teamId ? teamA : teamB;
      const loser = winner === teamA ? teamB : teamA;
      winner.wins += 1;
      loser.losses += 1;
      loser.rank = 2 ** (totalRounds - match.roundIndex - 1) + 1;
    }
  }

  const finalMatch = rounds.at(-1)?.[0];
  if (finalMatch?.status === "completed") byId.get(finalMatch.winnerId).rank = 1;

  return rows.sort((a, b) => {
    if (a.rank !== b.rank) {
      if (a.rank === null) return 1;
      if (b.rank === null) return -1;
      return a.rank - b.rank;
    }
    const differential = (b.pointsFor - b.pointsAgainst) - (a.pointsFor - a.pointsAgainst);
    return differential || b.wins - a.wins || a.seed - b.seed;
  });
}

export function getChampion(teams, rounds) {
  const finalMatch = rounds.at(-1)?.[0];
  if (finalMatch?.status !== "completed") return null;
  return teams.find((team) => team.id === finalMatch.winnerId) ?? null;
}
