import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";

const root = path.dirname(fileURLToPath(import.meta.url));
const words = JSON.parse(fs.readFileSync(path.join(root, "data", "words.json"), "utf8"));
const familiarExtra = JSON.parse(fs.readFileSync(path.join(root, "data", "familiar-extra.json"), "utf8"));
const categories = {
  familiar: { label: "Familiar", words: [...new Set([...words.familiar, ...familiarExtra])] },
  personas: { label: "Personas", words: [...new Set(words.personas)] },
  lugares: { label: "Lugares", words: [...new Set(words.lugares)] },
  personas_lugares: {
    label: "Personas y lugares",
    words: [...new Set([...words.personas, ...words.lugares])]
  }
};

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const games = new Map();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.static(path.join(root, "public")));
app.get("/health", (_req, res) => res.status(200).json({ status: "ok" }));

function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 5 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
  } while (games.has(code));
  return code;
}

function shuffledDifferent(items, previousOrders) {
  const isPreviousOrder = (candidate) => previousOrders.some(
    (previous) => previous.length === candidate.length && previous.every((word, index) => word === candidate[index])
  );
  let result = shuffled(items);
  let attempts = 0;
  while (isPreviousOrder(result) && attempts < 16) {
    result = shuffled(items);
    attempts += 1;
  }
  if (isPreviousOrder(result)) {
    for (let offset = 1; offset < result.length; offset += 1) {
      const rotated = result.slice(offset).concat(result.slice(0, offset));
      if (!isPreviousOrder(rotated)) return rotated;
    }
  }
  return result;
}

function cleanName(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 24) : "";
}

function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function getGame(socket) {
  return games.get(socket.data.code);
}

function activeTeam(game) {
  return game.teams[game.turnIndex];
}

function makeSnapshot(game, socket) {
  const isSameDevice = game.mode === "same_device";
  const canStartTurn = game.status === "playing" && game.turnStatus === "ready" &&
    (isSameDevice || socket.data.teamId === activeTeam(game)?.id);
  const canResumeTurn = game.status === "playing" && game.turnStatus === "paused" &&
    (isSameDevice || socket.data.teamId === activeTeam(game)?.id);
  const canSeeWord = game.status === "playing" && game.turnStatus === "active" &&
    (isSameDevice || socket.data.teamId === activeTeam(game)?.id);
  const remainingCount = game.remaining.size;
  const secondsLeft = game.turnStatus === "paused"
    ? game.pausedSecondsLeft
    : game.turnStatus === "active" && game.deadline
      ? Math.max(0, Math.ceil((game.deadline - Date.now()) / 1000))
      : 0;
  return {
    code: game.code,
    mode: game.mode,
    settings: game.settings,
    status: game.status,
    turnStatus: game.turnStatus,
    teams: game.teams.map(({ id, name, score, phaseScores }) => ({ id, name, score, phaseScores })),
    phase: game.phase,
    phaseAnnouncement: game.phaseAnnouncement,
    turnTeamId: game.status === "playing" ? activeTeam(game)?.id : null,
    turnTeamName: game.status === "playing" ? activeTeam(game)?.name : null,
    secondsLeft,
    remainingCount,
    totalWords: game.selectedWords.length,
    currentWord: canSeeWord ? game.currentWord : null,
    wordId: canSeeWord ? game.wordId : null,
    canStartTurn,
    canResumeTurn,
    host: socket.data.hostToken === game.hostToken
  };
}

function broadcast(game) {
  for (const team of game.teams) {
    if (team.socketId) {
      const client = io.sockets.sockets.get(team.socketId);
      if (client) client.emit("state", makeSnapshot(game, client));
    }
  }
}

function fail(socket, message) {
  socket.emit("errorMessage", message);
}

function listAvailableGames() {
  return [...games.values()]
    .filter((game) => game.mode === "multiple_devices" && game.status === "waiting" && game.teams.length < 12)
    .map((game) => ({
      code: game.code,
      teamCount: game.teams.length,
      categoryLabel: game.settings.categoryLabel,
      wordCount: game.settings.wordCount
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

function broadcastGameList() {
  io.emit("gameList", listAvailableGames());
}

function selectWord(game) {
  return game.phaseOrder.find((word) => game.remaining.has(word) && !game.shownThisTurn.has(word)) || null;
}

function prepareTurn(game) {
  game.turnStatus = "ready";
  game.currentWord = null;
  game.deadline = null;
  game.pausedSecondsLeft = null;
  game.shownThisTurn = new Set();
}

function beginTurn(game) {
  game.turnStatus = "active";
  game.phaseAnnouncement = null;
  game.shownThisTurn = new Set();
  game.deadline = Date.now() + game.settings.roundSeconds * 1000;
  changeWord(game);
}

function changeWord(game) {
  const word = selectWord(game);
  if (!word) return false;
  game.currentWord = word;
  game.shownThisTurn.add(word);
  game.wordId += 1;
  return true;
}

function advanceTurn(game) {
  if (game.status !== "playing") return;
  game.turnIndex = (game.turnIndex + 1) % game.teams.length;
  prepareTurn(game);
  game.phaseAnnouncement = null;
  broadcast(game);
}

function advancePhaseOrFinish(game) {
  if (game.phase === 3) {
    game.status = "finished";
    game.turnStatus = "finished";
    game.currentWord = null;
    game.deadline = null;
    broadcast(game);
    return;
  }
  const completedPhase = game.phase;
  game.phase += 1;
  game.phaseOrder = shuffledDifferent(game.selectedWords, game.phaseOrderHistory);
  game.phaseOrderHistory.push([...game.phaseOrder]);
  game.remaining = new Set(game.selectedWords);
  prepareTurn(game);
  game.phaseAnnouncement = {
    completedPhase,
    nextPhase: game.phase,
    wordCount: game.selectedWords.length
  };
  broadcast(game);
}

function bindTeam(socket, game, team) {
  team.socketId = socket.id;
  socket.data.code = game.code;
  socket.data.teamId = team.id;
  delete socket.data.hostToken;
}

io.on("connection", (socket) => {
  socket.emit("catalog", Object.fromEntries(
    Object.entries(categories).map(([id, category]) => [id, { label: category.label, count: category.words.length }])
  ));
  socket.on("listGames", () => socket.emit("gameList", listAvailableGames()));

  socket.on("createGame", (payload = {}) => {
    const mode = payload.mode === "same_device" ? "same_device" : "multiple_devices";
    const category = categories[payload.category];
    const roundSeconds = Number(payload.roundSeconds);
    const wordCount = Number(payload.wordCount);
    const teamName = cleanName(payload.teamName) || "Equipo 1";
    if (!category || !Number.isInteger(roundSeconds) || roundSeconds < 15 || roundSeconds > 180) {
      return fail(socket, "Revisa la categoría y el tiempo de ronda (15 a 180 segundos).");
    }
    if (!Number.isInteger(wordCount) || wordCount < 5 || wordCount > category.words.length) {
      return fail(socket, `El número de palabras debe estar entre 5 y ${category.words.length} para esta categoría.`);
    }

    const code = randomCode();
    const hostToken = crypto.randomUUID();
    const team = {
      id: crypto.randomUUID(),
      token: crypto.randomUUID(),
      name: teamName,
      score: 0,
      phaseScores: [0, 0, 0],
      socketId: null
    };
    const game = {
      code,
      mode,
      settings: { category: payload.category, categoryLabel: category.label, roundSeconds, wordCount },
      status: "waiting",
      hostToken,
      teams: [team],
      selectedWords: [],
      remaining: new Set(),
      phase: 0,
      phaseAnnouncement: null,
      turnIndex: 0,
      turnStatus: "waiting",
      currentWord: null,
      deadline: null,
      pausedSecondsLeft: null,
      shownThisTurn: new Set(),
      wordId: 0
    };
    games.set(code, game);
    bindTeam(socket, game, team);
    socket.data.hostToken = hostToken;
    socket.emit("credentials", { code, token: team.token, teamId: team.id, hostToken });
    broadcast(game);
    broadcastGameList();
  });

  socket.on("joinGame", (payload = {}) => {
    const code = typeof payload.code === "string" ? payload.code.trim().toUpperCase() : "";
    const game = games.get(code);
    const teamName = cleanName(payload.teamName);
    if (!game) return fail(socket, "No se encuentra una partida con ese código.");
    if (game.mode !== "multiple_devices") return fail(socket, "Esta partida se juega desde un único móvil.");
    if (game.status !== "waiting") return fail(socket, "La partida ya ha comenzado y no admite más equipos.");
    if (!teamName) return fail(socket, "Escribe el nombre de tu equipo.");
    if (game.teams.length >= 12) return fail(socket, "La partida admite un máximo de 12 equipos.");
    if (game.teams.some((team) => team.name.toLocaleLowerCase("es") === teamName.toLocaleLowerCase("es"))) {
      return fail(socket, "Ya existe un equipo con ese nombre. Elige otro.");
    }
    const team = {
      id: crypto.randomUUID(),
      token: crypto.randomUUID(),
      name: teamName,
      score: 0,
      phaseScores: [0, 0, 0],
      socketId: null
    };
    game.teams.push(team);
    bindTeam(socket, game, team);
    socket.emit("credentials", { code, token: team.token, teamId: team.id });
    broadcast(game);
    broadcastGameList();
  });

  socket.on("resumeGame", (payload = {}) => {
    const code = typeof payload.code === "string" ? payload.code.trim().toUpperCase() : "";
    const game = games.get(code);
    if (!game || typeof payload.token !== "string") {
      return fail(socket, "No se pudo recuperar el equipo. Crea o únete a una partida.");
    }
    const team = game.teams.find((item) => item.token === payload.token);
    if (!team) return fail(socket, "No se pudo recuperar el equipo. Vuelve a unirte con el código.");
    bindTeam(socket, game, team);
    if (payload.hostToken === game.hostToken) socket.data.hostToken = game.hostToken;
    socket.emit("credentials", {
      code,
      token: team.token,
      teamId: team.id,
      ...(socket.data.hostToken ? { hostToken: game.hostToken } : {})
    });
    broadcast(game);
  });

  socket.on("addTeam", (payload = {}) => {
    const game = getGame(socket);
    if (!game || socket.data.hostToken !== game.hostToken || game.mode !== "same_device" || game.status !== "waiting") {
      return fail(socket, "No se puede añadir un equipo ahora.");
    }
    if (game.teams.length >= 12) return fail(socket, "La partida admite un máximo de 12 equipos.");
    const name = cleanName(payload.name);
    if (!name) return fail(socket, "Escribe el nombre del equipo.");
    if (game.teams.some((team) => team.name.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"))) {
      return fail(socket, "Ya existe un equipo con ese nombre.");
    }
    game.teams.push({
      id: crypto.randomUUID(),
      token: crypto.randomUUID(),
      name,
      score: 0,
      phaseScores: [0, 0, 0],
      socketId: socket.id
    });
    broadcast(game);
  });

  socket.on("removeTeam", (payload = {}) => {
    const game = getGame(socket);
    if (!game || socket.data.hostToken !== game.hostToken || game.mode !== "same_device" || game.status !== "waiting") {
      return fail(socket, "No se puede quitar un equipo ahora.");
    }
    if (game.teams.length <= 1) return fail(socket, "Debe quedar al menos un equipo.");
    const index = game.teams.findIndex((team) => team.id === payload.teamId);
    if (index <= 0) return fail(socket, "No se puede quitar el equipo principal.");
    game.teams.splice(index, 1);
    broadcast(game);
  });

  socket.on("startGame", () => {
    const game = getGame(socket);
    if (!game || socket.data.hostToken !== game.hostToken || game.status !== "waiting") {
      return fail(socket, "Solo quien creó la partida puede iniciarla.");
    }
    if (game.teams.length < 2) return fail(socket, "Se necesitan al menos dos equipos.");
    if (game.mode === "multiple_devices" && game.teams.some((team) => !team.socketId || !io.sockets.sockets.has(team.socketId))) {
      return fail(socket, "Todos los equipos deben estar conectados para empezar.");
    }
    game.selectedWords = shuffled(categories[game.settings.category].words).slice(0, game.settings.wordCount);
    game.phaseOrderHistory = [];
    game.phaseOrder = shuffledDifferent(game.selectedWords, game.phaseOrderHistory);
    game.phaseOrderHistory.push([...game.phaseOrder]);
    game.remaining = new Set(game.selectedWords);
    game.status = "playing";
    game.phase = 1;
    game.phaseAnnouncement = null;
    game.turnIndex = 0;
    prepareTurn(game);
    broadcast(game);
    broadcastGameList();
  });

  socket.on("startTurn", () => {
    const game = getGame(socket);
    if (!game || game.status !== "playing" || game.turnStatus !== "ready") return;
    if (game.mode !== "same_device" && socket.data.teamId !== activeTeam(game)?.id) {
      return fail(socket, "Solo el equipo al que le toca puede empezar su turno.");
    }
    beginTurn(game);
    broadcast(game);
  });

  socket.on("pauseTurn", () => {
    const game = getGame(socket);
    if (!game || game.status !== "playing" || game.turnStatus !== "active") return;
    if (game.mode !== "same_device" && socket.data.teamId !== activeTeam(game)?.id) {
      return fail(socket, "Solo el equipo que está jugando puede pausar el turno.");
    }
    if (Date.now() >= game.deadline) {
      advanceTurn(game);
      return;
    }
    game.pausedSecondsLeft = Math.max(1, Math.ceil((game.deadline - Date.now()) / 1000));
    game.turnStatus = "paused";
    game.deadline = null;
    broadcast(game);
  });

  socket.on("resumeTurn", () => {
    const game = getGame(socket);
    if (!game || game.status !== "playing" || game.turnStatus !== "paused") return;
    if (game.mode !== "same_device" && socket.data.teamId !== activeTeam(game)?.id) {
      return fail(socket, "Solo el equipo que está jugando puede reanudar el turno.");
    }
    game.turnStatus = "active";
    game.deadline = Date.now() + game.pausedSecondsLeft * 1000;
    game.pausedSecondsLeft = null;
    broadcast(game);
  });

  socket.on("answer", (payload = {}) => {
    const game = getGame(socket);
    if (!game || game.status !== "playing" || game.turnStatus !== "active") return;
    if (game.mode !== "same_device" && socket.data.teamId !== activeTeam(game)?.id) {
      return fail(socket, "Espera a que llegue el turno de tu equipo.");
    }
    if (Date.now() >= game.deadline) {
      advanceTurn(game);
      return;
    }
    if (payload.wordId !== game.wordId) return;
    if (payload.correct === true) {
      game.remaining.delete(game.currentWord);
      const team = activeTeam(game);
      team.score += 1;
      team.phaseScores[game.phase - 1] += 1;
      if (game.remaining.size === 0) {
        game.turnIndex = (game.turnIndex + 1) % game.teams.length;
        advancePhaseOrFinish(game);
        return;
      }
    }
    if (!changeWord(game)) {
      advanceTurn(game);
      return;
    }
    broadcast(game);
  });

  socket.on("leaveGame", () => {
    const game = getGame(socket);
    if (game) {
      for (const team of game.teams) {
        if (team.socketId === socket.id) team.socketId = null;
      }
      if (game.status === "waiting") {
        broadcast(game);
        broadcastGameList();
      } else {
        broadcast(game);
      }
    }
    delete socket.data.code;
    delete socket.data.teamId;
    delete socket.data.hostToken;
    socket.emit("leftGame");
  });

  socket.on("disconnect", () => {
    const game = getGame(socket);
    if (!game) return;
    const team = game.teams.find((item) => item.id === socket.data.teamId);
    if (team && team.socketId === socket.id) team.socketId = null;
    if (game.status === "waiting") {
      broadcast(game);
      broadcastGameList();
    }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const game of games.values()) {
    if (game.status === "playing" && game.turnStatus === "active" && game.deadline && now >= game.deadline) {
      advanceTurn(game);
    } else if (game.status === "playing" && game.turnStatus === "active" && game.deadline) {
      broadcast(game);
    }
  }
}, 1000);

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`TimesDown listening on port ${PORT}`);
});
