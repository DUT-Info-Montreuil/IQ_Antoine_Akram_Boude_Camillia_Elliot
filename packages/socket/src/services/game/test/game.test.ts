import fs from "fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Player, Question, Quizz } from "@razzia/common/types/game"
import type { Socket } from "@razzia/common/types/game/socket"
import type { ScoreEnBase } from "@razzia/socket/services/game/round-manager"
import {
  EVENTS,
  NO_TIME_LIMIT,
  QUESTION_TYPES,
  QUIZZ_MODES,
  SCORING_MODES,
} from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import {
  getPath,
  getResultById,
  getResultsMeta,
} from "@razzia/socket/services/config"
import Game from "@razzia/socket/services/game"
import { createFakeIo } from "@razzia/socket/test/fake-io"
import {
  createEstimationQuestion,
  createQuestion,
  createQuizz,
} from "@razzia/socket/test/fixtures"

const FIRST_QUESTION_DELAY_MS = 8000
const NEXT_QUESTION_DELAY_MS = 2000
const TICK_MS = 1000

const MANAGER = "manager"

const setup = (quizz: Quizz, players = ["Alice", "Bob"]) => {
  const fake = createFakeIo()
  const game = new Game(fake.io, MANAGER, quizz)
  const manager = fake.createSocket(MANAGER)

  game.reconnect(manager)

  const sockets = players.map((username) => {
    const socket = fake.createSocket(username.toLowerCase())

    game.join(socket, username)

    return socket
  })

  const status = (room: string) => fake.lastStatus(room)

  const reachAnswers = async (question: Question, first = true) => {
    await vi.advanceTimersByTimeAsync(
      (first ? FIRST_QUESTION_DELAY_MS : NEXT_QUESTION_DELAY_MS) +
        question.cooldown * 1000,
    )

    expect(status(game.gameId)?.name).toBe(STATUS.SELECT_ANSWER)
  }

  const start = async () => {
    void game.start(manager)
    await reachAnswers(quizz.questions[0])
  }

  return { ...fake, game, manager, sockets, status, start, reachAnswers }
}

beforeEach(() => {
  fs.rmSync(getPath("results"), { recursive: true, force: true })
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("joining a game", () => {
  it("requires a username unless usernames are generated", () => {
    const { game, createSocket } = setup(createQuizz([createQuestion()]), [])

    expect(game.join(createSocket("a"))).toBe("errors:auth.usernameTooShort")

    game.updateSettings({ generatedUsernames: true })

    expect(game.join(createSocket("b"), "Ignored")).toBeNull()
    expect(game.players[0].username).not.toBe("Ignored")
  })

  it("refuses players once the game is locked", () => {
    const { game, createSocket, lastEvent } = setup(
      createQuizz([createQuestion()]),
      [],
    )

    game.setLocked(true)

    expect(lastEvent(MANAGER, EVENTS.MANAGER.LOCK_UPDATED)?.data).toBe(true)
    expect(game.join(createSocket("a"), "Alice")).toBe("errors:game.locked")
  })

  it("refuses the same client twice", () => {
    const { game, createSocket } = setup(createQuizz([createQuestion()]), [
      "Alice",
    ])

    expect(game.join(createSocket("other-socket", "alice"), "Alice")).toBe(
      "errors:game.playerAlreadyConnected",
    )
  })

  it("notifies the manager and the players", () => {
    const { game, lastEvent } = setup(createQuizz([createQuestion()]))

    expect(lastEvent(MANAGER, EVENTS.MANAGER.NEW_PLAYER)?.data).toMatchObject({
      username: "Bob",
    })
    expect(lastEvent(game.gameId, EVENTS.GAME.TOTAL_PLAYERS)?.data).toBe(2)
  })

  it("lets the manager kick a player", () => {
    const { game, lastEvent } = setup(createQuizz([createQuestion()]))

    game.kickPlayer("alice")

    expect(game.players.map((p) => p.username)).toEqual(["Bob"])
    expect(lastEvent("alice", EVENTS.GAME.RESET)?.data).toBe(
      "errors:game.kickedByManager",
    )
  })
})

describe("quiz flow", () => {
  it("refuses to start without players", async () => {
    const { game, manager, lastEvent } = setup(
      createQuizz([createQuestion()]),
      [],
    )

    await game.start(manager)

    expect(game.started).toBe(false)
    expect(lastEvent(MANAGER, EVENTS.GAME.ERROR_MESSAGE)?.data).toBe(
      "errors:game.noPlayersConnected",
    )
  })

  it("refuses to start when every player is away", async () => {
    const { game, manager, sockets, lastEvent } = setup(
      createQuizz([createQuestion()]),
    )

    for (const socket of sockets) {
      game.setPlayerDisconnected(socket.id)
    }

    await game.start(manager)

    expect(game.started).toBe(false)
    expect(game.players).toHaveLength(0)
    expect(lastEvent(MANAGER, EVENTS.GAME.ERROR_MESSAGE)?.data).toBe(
      "errors:game.noPlayersConnected",
    )
  })

  it("removes away players when the game starts", async () => {
    const { game, sockets, start, lastEvent } = setup(
      createQuizz([createQuestion()]),
    )
    const [alice, bob] = sockets

    game.setPlayerDisconnected(bob.id)
    await start()

    expect(game.players.map((player) => player.id)).toEqual([alice.id])
    expect(lastEvent(MANAGER, EVENTS.MANAGER.REMOVE_PLAYER)?.data).toBe(bob.id)
  })

  it("plays a full game and saves the result", async () => {
    const questions = [
      createQuestion({ solutions: [0] }),
      createQuestion({ solutions: [1] }),
    ]
    const { game, sockets, status, start, reachAnswers } = setup(
      createQuizz(questions),
    )
    const [alice, bob] = sockets

    await start()

    expect(game.updateSettings({ answersOnly: true })).toBe(false)

    game.selectAnswer(alice, [0])
    await vi.advanceTimersByTimeAsync(5000)
    game.selectAnswer(bob, [1])
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status("alice")).toMatchObject({
      name: STATUS.SHOW_RESULT,
      data: { correct: true, points: 1000, rank: 1, aheadOfMe: null },
    })
    expect(status("bob")).toMatchObject({
      name: STATUS.SHOW_RESULT,
      data: { correct: false, rank: 2, aheadOfMe: "Alice" },
    })
    expect(status(MANAGER)).toMatchObject({
      name: STATUS.SHOW_RESPONSES,
      data: { responses: { 0: 1, 1: 1 } },
    })

    game.advance()

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_LEADERBOARD)

    game.advance()
    await reachAnswers(questions[1], false)
    await vi.advanceTimersByTimeAsync(questions[1].time * 1000)

    expect(status("alice")?.data).toMatchObject({ correct: false })

    game.advance()

    expect(status(MANAGER)).toMatchObject({
      name: STATUS.FINISHED,
      data: { top: [{ username: "Alice", points: 1000 }, { username: "Bob" }] },
    })
    expect(status("bob")?.data).toMatchObject({ rank: 2 })
    expect(status("bob")?.data.top).toEqual([
      { username: "Alice", points: 1000, rank: 1, oldRank: 1 },
      { username: "Bob", points: 0, rank: 2, oldRank: 2 },
    ])
    expect(getResultsMeta().at(0)).toMatchObject({
      gameMode: QUIZZ_MODES.QUIZ,
      playerCount: 2,
    })
  })

  it("lets the manager skip the remaining answer time", async () => {
    const { game, status, start } = setup(createQuizz([createQuestion()]))

    await start()
    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
  })

  it("ignores answers sent outside of the answer phase", async () => {
    const { game, sockets, status, manager } = setup(
      createQuizz([createQuestion({ time: NO_TIME_LIMIT })]),
    )
    const [alice, bob] = sockets

    game.selectAnswer(alice, [0])
    void game.start(manager)
    await vi.advanceTimersByTimeAsync(FIRST_QUESTION_DELAY_MS)

    expect(status(game.gameId)?.name).toBe(STATUS.SHOW_QUESTION)

    game.selectAnswer(alice, [0])
    await vi.advanceTimersByTimeAsync(3000)

    expect(status(game.gameId)?.name).toBe(STATUS.SELECT_ANSWER)

    game.selectAnswer(bob, [0])
    game.advance()
    game.selectAnswer(alice, [0])
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status("bob")?.data).toMatchObject({ correct: true, points: 1000 })
    expect(status("alice")?.data).toMatchObject({ correct: false })
  })

  it("ends the round once every connected player answered", async () => {
    const { game, sockets, status, start } = setup(
      createQuizz([createQuestion()]),
    )
    const [alice, bob] = sockets

    await start()
    game.setPlayerDisconnected(bob.id)
    game.selectAnswer(alice, [0])
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
  })

  it("ends the round when the last player left to answer leaves", async () => {
    const { game, sockets, status, start } = setup(
      createQuizz([createQuestion()]),
    )
    const [alice, bob] = sockets

    await start()
    game.selectAnswer(alice, [0])
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status(MANAGER)).toBeUndefined()

    game.setPlayerDisconnected(bob.id)
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
  })

  it("only counts the first answer of a player", async () => {
    const { game, sockets, status, start } = setup(
      createQuizz([createQuestion({ solutions: [0] })]),
      ["Alice", "Bob"],
    )
    const [alice] = sockets

    await start()
    game.selectAnswer(alice, [1])
    game.selectAnswer(alice, [0])
    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status("alice")?.data).toMatchObject({ correct: false })
  })

  it("skips the leaderboard between questions of the same category", async () => {
    const questions = [
      createQuestion({ category: "Geography" }),
      createQuestion({ category: "Geography " }),
    ]
    const { game, status, start } = setup(createQuizz(questions))

    await start()
    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)
    game.advance()

    expect(status(game.gameId)?.name).toBe(STATUS.SHOW_PREPARED)
  })

  it("shows the score movement of the whole round", async () => {
    const questions = [
      createQuestion({ category: "Round 1" }),
      createQuestion({ category: "Round 1" }),
      createQuestion({ category: "Round 2" }),
    ]
    const { game, sockets, status, start, reachAnswers } = setup(
      createQuizz(questions),
    )
    const [alice, bob] = sockets

    await start()
    game.selectAnswer(alice, [0])
    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)
    game.advance()

    await reachAnswers(questions[1], false)
    game.selectAnswer(bob, [0])
    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)
    game.advance()

    expect(status(MANAGER)).toMatchObject({
      name: STATUS.SHOW_LEADERBOARD,
      data: {
        oldLeaderboard: [{ points: 0 }, { points: 0 }],
        leaderboard: [{ points: 1000 }, { points: 1000 }],
      },
    })
  })

  it("scores by answer order when there is no time limit", async () => {
    const { game, sockets, status, start } = setup(
      createQuizz([createQuestion({ time: NO_TIME_LIMIT })]),
    )
    const [alice, bob] = sockets

    await start()
    await vi.advanceTimersByTimeAsync(60_000)
    game.selectAnswer(bob, [0])
    game.selectAnswer(alice, [0])
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status("bob")?.data).toMatchObject({ points: 1000 })
    expect(status("alice")?.data).toMatchObject({ points: 500 })
  })

  it("clamps estimations to the range and ignores invalid ones", async () => {
    const { game, sockets, status, start } = setup(
      createQuizz([createEstimationQuestion()]),
    )
    const [alice, bob] = sockets

    await start()
    game.selectAnswer(alice, [500])
    game.selectAnswer(bob, [Number.NaN])

    expect(status("alice")?.name).toBe(STATUS.WAIT)
    expect(status("bob")).toBeUndefined()

    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status(MANAGER)?.data).toMatchObject({ responses: { 100: 1 } })
  })

  it("advances automatically when enabled", async () => {
    const { game, status, start, events } = setup(
      createQuizz([createQuestion(), createQuestion()]),
    )

    game.updateSettings({
      autoAdvance: { enable: true, responsesDelay: 3, leaderboardDelay: 3 },
    })

    await start()
    // IQ (SCRUM-31) : la clôture est immédiate, sans attendre le tick du minuteur.
    game.advance()
    await vi.advanceTimersByTimeAsync(0)

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
    expect(events(MANAGER, EVENTS.MANAGER.AUTO_ADVANCE).at(-1)?.data).toEqual({
      seconds: 3,
      total: 3,
    })

    await vi.advanceTimersByTimeAsync(3000)

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_LEADERBOARD)
  })
})

describe("game result", () => {
  it("records the real correctness and points of every answer", async () => {
    const question = createQuestion({
      type: QUESTION_TYPES.MULTI,
      solutions: [0, 1],
      penalty: 100,
      options: { scoringMode: SCORING_MODES.STRICT },
    })
    const { game, sockets, start } = setup(createQuizz([question]), [
      "Alice",
      "Bob",
      "Carol",
    ])
    const [alice, bob] = sockets

    await start()
    game.selectAnswer(alice, [0])
    game.selectAnswer(bob, [0, 1])
    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)
    game.advance()

    const [meta] = getResultsMeta()

    expect(getResultById(meta.id).questions[0].playerAnswers).toEqual([
      { playerName: "Alice", answerIds: [0], correct: false, points: -100 },
      { playerName: "Bob", answerIds: [0, 1], correct: true, points: 1000 },
      { playerName: "Carol", answerIds: null, correct: false, points: 0 },
    ])
  })
})

describe("survey flow", () => {
  it("collects answers without scoring them", async () => {
    const quizz = createQuizz(
      [createQuestion({ solutions: undefined })],
      QUIZZ_MODES.SURVEY,
    )
    const { game, sockets, status, start } = setup(quizz)
    const [alice, bob] = sockets

    await start()
    game.selectAnswer(alice, [2])
    game.selectAnswer(bob, [2])
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status("alice")?.name).toBe(STATUS.WAIT)
    expect(status(MANAGER)).toMatchObject({
      name: STATUS.SHOW_RESPONSES,
      data: { responses: { 2: 2 } },
    })

    game.advance()

    expect(status(MANAGER)).toMatchObject({
      name: STATUS.SUMMARY,
      data: { totalPlayers: 2, totalQuestions: 1 },
    })
    expect(getResultsMeta().at(0)?.gameMode).toBe(QUIZZ_MODES.SURVEY)
  })
})

describe("player connection updates", () => {
  it("tells the manager when a player's connection times out", () => {
    const { game, sockets, lastEvent } = setup(createQuizz([createQuestion()]))
    const [alice] = sockets

    game.setPlayerDisconnected(alice.id, true)

    expect(
      lastEvent(MANAGER, EVENTS.MANAGER.PLAYER_UPDATED)?.data,
    ).toMatchObject({
      previousId: alice.id,
      player: { id: alice.id, connected: false },
      timedOut: true,
    })
  })

  it("tells the manager when a player comes back on a new socket", () => {
    const { game, sockets, createSocket, lastEvent } = setup(
      createQuizz([createQuestion()]),
    )
    const [alice] = sockets

    game.setPlayerDisconnected(alice.id)
    game.reconnect(createSocket("alice-new", "alice"))

    expect(
      lastEvent(MANAGER, EVENTS.MANAGER.PLAYER_UPDATED)?.data,
    ).toMatchObject({
      previousId: alice.id,
      player: { id: "alice-new", connected: true },
      timedOut: false,
    })
  })

  it("only counts connected players in the lobby", () => {
    const { game, sockets, createSocket, lastEvent } = setup(
      createQuizz([createQuestion()]),
    )
    const [alice] = sockets

    game.setPlayerDisconnected(alice.id)

    expect(lastEvent(game.gameId, EVENTS.GAME.TOTAL_PLAYERS)?.data).toBe(1)

    game.reconnect(createSocket("alice-new", "alice"))

    expect(lastEvent(game.gameId, EVENTS.GAME.TOTAL_PLAYERS)?.data).toBe(2)
  })

  it("keeps counting away players once the game started", async () => {
    const { game, sockets, start, lastEvent } = setup(
      createQuizz([createQuestion()]),
    )
    const [alice] = sockets

    await start()
    game.setPlayerDisconnected(alice.id)

    expect(lastEvent(game.gameId, EVENTS.GAME.TOTAL_PLAYERS)?.data).toBe(2)
  })
})

describe("reconnection", () => {
  it("restores a disconnected player on a new socket", async () => {
    const { game, sockets, start, createSocket, lastEvent } = setup(
      createQuizz([createQuestion()]),
    )
    const [alice] = sockets

    await start()
    game.setPlayerDisconnected(alice.id)

    const newSocket = createSocket("alice-new", "alice")

    game.reconnect(newSocket)

    expect(game.players[0]).toMatchObject({ id: "alice-new", connected: true })
    expect(
      lastEvent("alice-new", EVENTS.PLAYER.SUCCESS_RECONNECT)?.data,
    ).toMatchObject({
      currentQuestion: { current: 1, total: 1 },
      status: { name: STATUS.SELECT_ANSWER },
    })
  })

  it("lets a player take over a connection not closed yet", async () => {
    const { game, sockets, start, createSocket, lastEvent, disconnected } =
      setup(createQuizz([createQuestion()]))
    const [alice] = sockets

    await start()
    game.reconnect(createSocket("alice-new", "alice"))

    expect(game.players[0]).toMatchObject({ id: "alice-new", connected: true })
    expect(
      lastEvent("alice-new", EVENTS.PLAYER.SUCCESS_RECONNECT),
    ).toBeDefined()
    expect(disconnected).toEqual([alice.id])
  })

  it("keeps the answer of a player who reconnects before the result", async () => {
    const { game, sockets, start, createSocket, status } = setup(
      createQuizz([createQuestion({ solutions: [0] })]),
    )
    const [alice] = sockets

    await start()
    game.selectAnswer(alice, [0])
    game.setPlayerDisconnected(alice.id)
    game.reconnect(createSocket("alice-new", "alice"))
    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status("alice-new")?.data).toMatchObject({ correct: true })
  })

  it("refuses a second answer after a reconnection", async () => {
    const { game, sockets, start, createSocket, status } = setup(
      createQuizz([createQuestion({ solutions: [0] })]),
    )
    const [alice] = sockets

    await start()
    game.selectAnswer(alice, [0])

    const aliceNew = createSocket("alice-new", "alice")

    game.reconnect(aliceNew)
    game.selectAnswer(aliceNew, [1])
    game.advance()
    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(status("alice-new")?.data).toMatchObject({ correct: true })
  })

  it("hands the game over to the latest manager connection", () => {
    const { game, createSocket, lastEvent, disconnected } = setup(
      createQuizz([createQuestion()]),
    )

    game.reconnect(createSocket("manager-tab-2", MANAGER))

    expect(game.manager).toMatchObject({ id: "manager-tab-2", connected: true })
    expect(
      lastEvent("manager-tab-2", EVENTS.MANAGER.SUCCESS_RECONNECT),
    ).toBeDefined()
    expect(lastEvent(MANAGER, EVENTS.GAME.RESET)?.data).toBe(
      "errors:game.managerAlreadyConnected",
    )
    expect(disconnected).toEqual([MANAGER])
  })
})

describe("manager grace period", () => {
  const GRACE_MS = 30_000

  it("closes the lobby when the manager does not come back in time", async () => {
    const { game } = setup(createQuizz([createQuestion()]))
    const onTimeout = vi.fn()

    game.setManagerDisconnected()
    game.waitForManager(onTimeout)
    await vi.advanceTimersByTimeAsync(GRACE_MS - TICK_MS)

    expect(onTimeout).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(TICK_MS)

    expect(onTimeout).toHaveBeenCalledOnce()
  })

  it("keeps the lobby when the manager comes back in time", async () => {
    const { game, createSocket } = setup(createQuizz([createQuestion()]))
    const onTimeout = vi.fn()

    game.setManagerDisconnected()
    game.waitForManager(onTimeout)
    await vi.advanceTimersByTimeAsync(GRACE_MS / 2)
    game.reconnect(createSocket("manager-new", MANAGER))
    await vi.advanceTimersByTimeAsync(GRACE_MS)

    expect(onTimeout).not.toHaveBeenCalled()
  })
})

describe("closing a question (IQ, SCRUM-31)", () => {
  const questionClosed = (fake: ReturnType<typeof setup>, room: string) =>
    fake.events(room, EVENTS.GAME.QUESTION_CLOSED).map((e) => e.data)

  it("closes the question for everyone right away when the manager asks", async () => {
    const partie = setup(createQuizz([createQuestion({ time: 30 })]))
    const { game, sockets, status, start, events } = partie
    const [alice] = sockets

    await start()
    game.selectAnswer(alice, [0])

    const cooldownsBefore = events(game.gameId, EVENTS.GAME.COOLDOWN).length

    expect(game.cloreQuestion()).toBe(true)
    expect(game.accepteReponses).toBe(false)

    // No timer tick needed: only pending promises are flushed.
    await vi.advanceTimersByTimeAsync(0)

    expect(questionClosed(partie, game.gameId)).toEqual([
      { question: 1, raison: "ENSEIGNANT" },
    ])
    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
    expect(status("alice")).toMatchObject({
      name: STATUS.SHOW_RESULT,
      data: { correct: true },
    })
    expect(status("bob")).toMatchObject({
      name: STATUS.SHOW_RESULT,
      data: { correct: false },
    })

    await vi.advanceTimersByTimeAsync(5000)

    expect(events(game.gameId, EVENTS.GAME.COOLDOWN)).toHaveLength(
      cooldownsBefore,
    )
  })

  it("ignores answers sent after the closing", async () => {
    const { game, sockets, status, start } = setup(
      createQuizz([createQuestion({ time: 30 })]),
    )
    const [alice] = sockets

    await start()
    game.cloreQuestion()
    game.selectAnswer(alice, [0])
    await vi.advanceTimersByTimeAsync(0)

    expect(status("alice")?.data).toMatchObject({ correct: false })
  })

  it("does nothing more on a second request, so results are not skipped", async () => {
    const partie = setup(createQuizz([createQuestion(), createQuestion()]))
    const { game, status, start } = partie

    await start()
    game.cloreQuestion()
    await vi.advanceTimersByTimeAsync(0)

    expect(game.cloreQuestion()).toBe(false)
    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
    expect(questionClosed(partie, game.gameId)).toHaveLength(1)
  })

  it("refuses to close a question that does not take answers yet", async () => {
    const partie = setup(createQuizz([createQuestion()]))
    const { game, manager } = partie

    expect(game.cloreQuestion()).toBe(false)

    void game.start(manager)
    await vi.advanceTimersByTimeAsync(FIRST_QUESTION_DELAY_MS)

    expect(partie.status(game.gameId)?.name).toBe(STATUS.SHOW_QUESTION)
    expect(game.cloreQuestion()).toBe(false)
    expect(questionClosed(partie, game.gameId)).toEqual([])
  })

  it.each([
    {
      raison: "TEMPS_ECOULE",
      close: () => vi.advanceTimersByTimeAsync(10 * TICK_MS),
    },
    {
      raison: "ENSEIGNANT",
      close: (game: Game) => {
        game.advance()

        return vi.advanceTimersByTimeAsync(0)
      },
    },
    {
      raison: "TOUS_ONT_REPONDU",
      close: (game: Game, sockets: ReturnType<typeof setup>["sockets"]) => {
        sockets.forEach((socket) => {
          game.selectAnswer(socket, [0])
        })

        return vi.advanceTimersByTimeAsync(0)
      },
    },
  ])(
    "tells everyone the question is closed ($raison)",
    async ({ raison, close }) => {
      const partie = setup(createQuizz([createQuestion()]))

      await partie.start()
      await close(partie.game, partie.sockets)

      expect(questionClosed(partie, partie.game.gameId)).toEqual([
        { question: 1, raison },
      ])
      expect(partie.status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
    },
  )

  it("stops a game removed during a question without sending results", async () => {
    const partie = setup(createQuizz([createQuestion()]))
    const { game, status, start } = partie

    await start()
    game.dispose()
    await vi.advanceTimersByTimeAsync(20 * TICK_MS)

    expect(game.started).toBe(false)
    expect(questionClosed(partie, game.gameId)).toEqual([])
    expect(status("alice")?.name).not.toBe(STATUS.SHOW_RESULT)
    expect(status(MANAGER)).toBeUndefined()
  })
})

describe("launching a question (IQ, SCRUM-27)", () => {
  const READING_MS = 3000

  it("opens the answers after the reading delay and closes them at the server deadline", async () => {
    const partie = setup(createQuizz([createQuestion({ time: 10 })]))
    const { game, manager, status, events } = partie

    void game.start(manager)
    await vi.advanceTimersByTimeAsync(FIRST_QUESTION_DELAY_MS)

    expect(status(game.gameId)).toMatchObject({
      name: STATUS.SHOW_QUESTION,
      data: { cooldown: 3 },
    })

    await vi.advanceTimersByTimeAsync(READING_MS - 1)

    expect(game.accepteReponses).toBe(false)

    await vi.advanceTimersByTimeAsync(1)

    expect(status(game.gameId)).toMatchObject({
      name: STATUS.SELECT_ANSWER,
      data: { time: 10 },
    })

    await vi.advanceTimersByTimeAsync(10 * TICK_MS - 1)

    expect(game.accepteReponses).toBe(true)
    expect(
      events(game.gameId, EVENTS.GAME.COOLDOWN).map((e) => e.data),
    ).toEqual([2, 1, 9, 8, 7, 6, 5, 4, 3, 2, 1])

    await vi.advanceTimersByTimeAsync(1)

    expect(game.accepteReponses).toBe(false)
    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
  })

  it("gives the opening hook the deadline of the timer", async () => {
    const ouverture = vi.fn(() => Promise.resolve())
    const { game, start } = setup(createQuizz([createQuestion({ time: 20 })]))

    game.setCrochets({ ouverture })
    await start()

    const [[indice, echeance]] = ouverture.mock.calls as unknown as Array<
      [number, Date]
    >

    expect(indice).toBe(0)
    expect(echeance.getTime() - Date.now()).toBe(20 * TICK_MS)
  })

  it("keeps the deadline fixed when the opening takes time", async () => {
    const ecriture = 400
    const partie = setup(createQuizz([createQuestion({ time: 10 })]))
    const { game, manager, status } = partie

    game.setCrochets({
      ouverture: () =>
        new Promise((resolve) => {
          setTimeout(resolve, ecriture)
        }),
    })
    void game.start(manager)
    await vi.advanceTimersByTimeAsync(
      FIRST_QUESTION_DELAY_MS + READING_MS + ecriture,
    )

    // 9.6 s left: shown as 10, closed 9.6 s later.
    expect(status(game.gameId)).toMatchObject({
      name: STATUS.SELECT_ANSWER,
      data: { time: 10 },
    })

    await vi.advanceTimersByTimeAsync(10 * TICK_MS - ecriture - 1)

    expect(game.accepteReponses).toBe(true)

    await vi.advanceTimersByTimeAsync(1)

    expect(game.accepteReponses).toBe(false)
  })

  it("does not open a question whose opening failed, and lets the manager retry", async () => {
    const ouverture = vi
      .fn<(_indice: number, _echeance?: Date) => Promise<void>>()
      .mockRejectedValueOnce(new Error("base indisponible"))
      .mockResolvedValue(undefined)
    const erreurConsole = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined)
    const partie = setup(createQuizz([createQuestion({ time: 10 })]))
    const { game, manager, status, lastEvent } = partie

    game.setCrochets({ ouverture })
    void game.start(manager)
    await vi.advanceTimersByTimeAsync(FIRST_QUESTION_DELAY_MS + READING_MS)

    expect(erreurConsole).toHaveBeenCalled()
    expect(lastEvent(MANAGER, EVENTS.GAME.ERROR_MESSAGE)?.data).toBe(
      "errors:seance.lancementImpossible",
    )
    expect(status(game.gameId)?.name).toBe(STATUS.SHOW_QUESTION)
    expect(game.accepteReponses).toBe(false)
    // Without a launch in the database, it does not block opening another quiz.
    expect(game.questionOuverte).toBe(false)
    // Closing has nothing to close.
    expect(game.cloreQuestion()).toBe(false)

    // Nothing moves on by itself.
    await vi.advanceTimersByTimeAsync(60 * TICK_MS)

    expect(status(game.gameId)?.name).toBe(STATUS.SHOW_QUESTION)

    // A manager reloading the page is told again.
    game.reconnect(partie.createSocket("manager-new", MANAGER))

    expect(lastEvent("manager-new", EVENTS.GAME.ERROR_MESSAGE)?.data).toBe(
      "errors:seance.lancementImpossible",
    )

    game.advance()
    await vi.advanceTimersByTimeAsync(0)

    expect(ouverture).toHaveBeenCalledTimes(2)
    expect(status(game.gameId)).toMatchObject({
      name: STATUS.SELECT_ANSWER,
      data: { time: 10 },
    })
    expect(game.accepteReponses).toBe(true)
    expect(game.questionOuverte).toBe(true)

    // A second click during the retry only closes the question now open.
    game.advance()
    await vi.advanceTimersByTimeAsync(0)

    expect(ouverture).toHaveBeenCalledTimes(2)
    expect(status("manager-new")?.name).toBe(STATUS.SHOW_RESPONSES)
  })

  it("closes the launch of a game removed while it was being opened", async () => {
    let terminer: () => void = () => undefined
    const cloture = vi.fn(() => Promise.resolve())
    const partie = setup(createQuizz([createQuestion()]))
    const { game, manager, status } = partie

    game.setCrochets({
      ouverture: () =>
        new Promise<void>((resolve) => {
          terminer = resolve
        }),
      cloture,
    })
    void game.start(manager)
    await vi.advanceTimersByTimeAsync(FIRST_QUESTION_DELAY_MS + READING_MS)
    game.dispose()
    terminer()
    await vi.advanceTimersByTimeAsync(0)

    expect(cloture).toHaveBeenCalledTimes(1)
    expect(game.accepteReponses).toBe(false)
    expect(status(game.gameId)?.name).toBe(STATUS.SHOW_QUESTION)
  })

  it("never moves on by itself in a session, whatever the settings say", async () => {
    const { game, status, start, events } = setup(
      createQuizz([createQuestion(), createQuestion()]),
    )

    game.imposerAvanceManuelle()

    expect(
      game.updateSettings({
        autoAdvance: { enable: true, responsesDelay: 3, leaderboardDelay: 3 },
      }),
    ).toBe(true)
    expect(game.settings.autoAdvance).toEqual({
      enable: false,
      responsesDelay: 3,
      leaderboardDelay: 3,
    })

    await start()
    await vi.advanceTimersByTimeAsync(10 * TICK_MS)

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)

    await vi.advanceTimersByTimeAsync(120 * TICK_MS)

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_RESPONSES)
    expect(events(MANAGER, EVENTS.MANAGER.AUTO_ADVANCE)).toEqual([])

    // The next question only comes on the manager's click.
    game.advance()

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_LEADERBOARD)

    game.advance()
    await vi.advanceTimersByTimeAsync(NEXT_QUESTION_DELAY_MS)

    expect(status(game.gameId)?.name).toBe(STATUS.SHOW_QUESTION)
  })

  it("gives a reconnecting player the time left, not the full duration", async () => {
    const { game, start, createSocket, lastEvent } = setup(
      createQuizz([createQuestion({ time: 30 })]),
    )

    await start()
    await vi.advanceTimersByTimeAsync(12 * TICK_MS + 300)
    game.reconnect(createSocket("alice-new", "alice"))

    expect(
      lastEvent("alice-new", EVENTS.PLAYER.SUCCESS_RECONNECT)?.data,
    ).toMatchObject({
      status: { name: STATUS.SELECT_ANSWER, data: { time: 18 } },
    })
  })

  it("gives a player reconnecting during the reading the reading time left", async () => {
    const { game, manager, createSocket, lastEvent } = setup(
      createQuizz([createQuestion({ cooldown: 5 })]),
    )

    void game.start(manager)
    await vi.advanceTimersByTimeAsync(FIRST_QUESTION_DELAY_MS + 2 * TICK_MS)
    game.reconnect(createSocket("alice-new", "alice"))

    expect(
      lastEvent("alice-new", EVENTS.PLAYER.SUCCESS_RECONNECT)?.data,
    ).toMatchObject({
      status: { name: STATUS.SHOW_QUESTION, data: { cooldown: 3 } },
    })
  })

  it("gives a reconnecting manager the time left and the answers received", async () => {
    const { game, sockets, start, createSocket, lastEvent } = setup(
      createQuizz([createQuestion({ time: 30 })]),
    )
    const [alice] = sockets

    await start()
    game.selectAnswer(alice, [0])
    await vi.advanceTimersByTimeAsync(5 * TICK_MS)

    const manager = createSocket("manager-new", MANAGER)

    game.reconnect(manager)

    expect(
      lastEvent("manager-new", EVENTS.MANAGER.SUCCESS_RECONNECT)?.data,
    ).toMatchObject({
      currentQuestion: { current: 1, total: 1 },
      status: { name: STATUS.SELECT_ANSWER, data: { time: 25 } },
    })
    expect(lastEvent("manager-new", EVENTS.GAME.PLAYER_ANSWER)?.data).toBe(1)
  })

  it("shows the current question to a player joining late, who can still answer", async () => {
    const { game, start, createSocket, lastEvent, status } = setup(
      createQuizz([createQuestion({ time: 30, solutions: [0] })]),
    )

    await start()
    await vi.advanceTimersByTimeAsync(10 * TICK_MS)

    const carol = createSocket("carol")

    expect(game.inscrireParticipant(carol, "Carol")).toBeNull()
    expect(lastEvent("carol", EVENTS.GAME.UPDATE_QUESTION)?.data).toEqual({
      current: 1,
      total: 1,
    })
    expect(status("carol")).toMatchObject({
      name: STATUS.SELECT_ANSWER,
      data: { time: 20, totalPlayer: 3 },
    })

    game.selectAnswer(carol, [0])
    game.cloreQuestion()
    await vi.advanceTimersByTimeAsync(0)

    expect(status("carol")?.data).toMatchObject({ correct: true })
  })

  it("makes a player joining after the closing wait for what comes next", async () => {
    const { game, start, createSocket, status } = setup(
      createQuizz([createQuestion(), createQuestion()]),
    )

    await start()
    game.cloreQuestion()
    await vi.advanceTimersByTimeAsync(0)

    const carol = createSocket("carol")

    expect(game.join(carol, "Carol")).toBeNull()
    expect(status("carol")).toEqual({
      name: STATUS.WAIT,
      data: { text: "game:attenteSuite" },
    })
  })

  it("sends nothing more than the join to a player arriving in the lobby", () => {
    const { game, createSocket, events } = setup(
      createQuizz([createQuestion()]),
    )
    const carol = createSocket("carol")

    game.join(carol, "Carol")

    expect(events("carol", EVENTS.GAME.STATUS)).toEqual([])
    expect(events("carol", EVENTS.GAME.UPDATE_QUESTION)).toEqual([])
  })
})

describe("score and rank (IQ, SCRUM-32)", () => {
  it("shows each player the session points as stored, penalty included", async () => {
    const { game, sockets, start, status } = setup(
      createQuizz([createQuestion({ time: 30 })]),
    )
    const [alice, bob] = sockets

    await start()
    game.selectAnswer(alice, [0], { points: 1624, tempsReponseMs: 11_280 })
    game.selectAnswer(bob, [1], { points: -150, tempsReponseMs: 4000 })
    await vi.advanceTimersByTimeAsync(0)

    expect(status("alice")?.data).toMatchObject({
      correct: true,
      points: 1624,
      myPoints: 1624,
      rank: 1,
    })
    expect(status("bob")?.data).toMatchObject({
      correct: false,
      points: -150,
      myPoints: 0,
      rank: 2,
      aheadOfMe: "Alice",
    })
  })

  it("ranks the faster player first on equal points, and shares a perfect tie", async () => {
    const { game, sockets, start, status } = setup(
      createQuizz([createQuestion({ time: 30 })]),
      ["Alice", "Bob", "Carol"],
    )
    const [alice, bob, carol] = sockets

    await start()
    game.selectAnswer(alice, [0], { points: 1500, tempsReponseMs: 9000 })
    game.selectAnswer(bob, [0], { points: 1500, tempsReponseMs: 2000 })
    game.selectAnswer(carol, [0], { points: 1500, tempsReponseMs: 9000 })
    await vi.advanceTimersByTimeAsync(0)

    expect(status("bob")?.data).toMatchObject({ rank: 1, aheadOfMe: null })
    expect(status("alice")?.data).toMatchObject({ rank: 2 })
    expect(status("carol")?.data).toMatchObject({ rank: 2 })
  })

  it("uses the cumulated time for the final ranks too", async () => {
    const { game, sockets, start, status, reachAnswers } = setup(
      createQuizz([createQuestion({ time: 30 }), createQuestion({ time: 30 })]),
    )
    const [alice, bob] = sockets

    await start()
    game.selectAnswer(alice, [0], { points: 1000, tempsReponseMs: 3000 })
    game.selectAnswer(bob, [0], { points: 1000, tempsReponseMs: 5000 })
    await vi.advanceTimersByTimeAsync(0)
    game.advance()
    game.advance()
    await reachAnswers(createQuestion({ time: 30 }), false)
    game.selectAnswer(alice, [0], { points: 500, tempsReponseMs: 9000 })
    game.selectAnswer(bob, [0], { points: 500, tempsReponseMs: 1000 })
    await vi.advanceTimersByTimeAsync(0)
    game.advance()

    // Same points (1 500): Bob 6 s in all, Alice 12 s.
    expect(status("bob")).toMatchObject({
      name: STATUS.FINISHED,
      data: { rank: 1 },
    })
    expect(status("alice")).toMatchObject({
      name: STATUS.FINISHED,
      data: { rank: 2 },
    })
  })
})

describe("display after a question (IQ, SCRUM-33)", () => {
  const twoQuestions = () =>
    createQuizz([
      createQuestion({ question: "Q1 ?", note: "Voir la page 3" }),
      createQuestion({ question: "Q2 ?" }),
    ])
  const answerAll = async (game: Game, [alice, bob]: Socket[]) => {
    game.selectAnswer(alice, [0])
    game.selectAnswer(bob, [2])
    await vi.advanceTimersByTimeAsync(0)
  }

  it("STATISTIQUES: shows the manager the right answer and the counts read from the database", async () => {
    const quizz = twoQuestions()
    const { game, sockets, start, status } = setup(quizz)
    const statistiques = vi.fn(() =>
      Promise.resolve({ parProposition: [3, 0, 1, 0], total: 4 }),
    )

    game.definirAffichage("STATISTIQUES")
    game.setCrochets({ statistiques })
    await start()
    await answerAll(game, sockets)

    expect(statistiques).toHaveBeenCalledWith(0)
    expect(status(MANAGER)).toEqual({
      name: STATUS.SHOW_STATS,
      data: {
        question: "Q1 ?",
        answers: ["A", "B", "C", "D"],
        solutions: [0],
        media: undefined,
        type: QUESTION_TYPES.SINGLE,
        note: "Voir la page 3",
        repartition: [3, 0, 1, 0],
        pourcentages: [75, 0, 25, 0],
        totalReponses: 4,
        totalJoueurs: 2,
      },
    })
    // Les étudiants ont toujours leur résultat.
    expect(status("alice")).toMatchObject({
      name: STATUS.SHOW_RESULT,
      data: { correct: true },
    })

    // Pas de classement : « Suivant » passe à la question suivante.
    game.advance()

    expect(status(game.gameId)).toMatchObject({
      name: STATUS.SHOW_PREPARED,
      data: { questionNumber: 2 },
    })
  })

  it("STATISTIQUES: falls back to the answers the engine received if the database read fails", async () => {
    const { game, sockets, start, status } = setup(twoQuestions())
    const erreur = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined)

    game.definirAffichage("STATISTIQUES")
    game.setCrochets({
      statistiques: () => Promise.reject(new Error("base indisponible")),
    })
    await start()
    await answerAll(game, sockets)

    expect(status(MANAGER)).toMatchObject({
      name: STATUS.SHOW_STATS,
      data: {
        repartition: [1, 0, 1, 0],
        pourcentages: [50, 0, 50, 0],
        totalReponses: 2,
      },
    })
    expect(erreur).toHaveBeenCalled()
  })

  it("STATISTIQUES: gives 0 % everywhere when nobody answered, and pads a short count", async () => {
    const { game, start, status } = setup(twoQuestions())

    game.definirAffichage("STATISTIQUES")
    game.setCrochets({
      statistiques: () => Promise.resolve({ parProposition: [], total: 0 }),
    })
    await start()
    game.advance()
    await vi.advanceTimersByTimeAsync(0)

    expect(status(MANAGER)).toMatchObject({
      name: STATUS.SHOW_STATS,
      data: {
        repartition: [0, 0, 0, 0],
        pourcentages: [0, 0, 0, 0],
        totalReponses: 0,
        totalJoueurs: 2,
      },
    })
  })

  it("AUCUN: scores and tells the students, leaves the manager screen, and Next opens the next question", async () => {
    const { game, sockets, start, status, events } = setup(twoQuestions())

    game.definirAffichage("AUCUN")
    await start()
    await answerAll(game, sockets)

    expect(status("alice")).toMatchObject({
      name: STATUS.SHOW_RESULT,
      data: { correct: true, rank: 1 },
    })
    expect(status("bob")).toMatchObject({
      name: STATUS.SHOW_RESULT,
      data: { correct: false, myPoints: 0 },
    })

    game.advance()

    expect(status(game.gameId)).toMatchObject({
      name: STATUS.SHOW_PREPARED,
      data: { questionNumber: 2 },
    })

    const ecransManager = events(MANAGER, EVENTS.GAME.STATUS).map(
      (e) => (e.data as { name: string }).name,
    )

    expect(ecransManager).not.toContain(STATUS.SHOW_RESPONSES)
    expect(ecransManager).not.toContain(STATUS.SHOW_STATS)
    expect(ecransManager).not.toContain(STATUS.SHOW_LEADERBOARD)
  })

  it("CLASSEMENT: shows the right answer, then the leaderboard, without reading statistics", async () => {
    const { game, sockets, start, status } = setup(twoQuestions())
    const statistiques = vi.fn()

    game.definirAffichage("CLASSEMENT")
    game.setCrochets({ statistiques })
    await start()
    await answerAll(game, sockets)

    expect(status(MANAGER)).toMatchObject({
      name: STATUS.SHOW_RESPONSES,
      data: { solutions: [0], responses: { 0: 1, 2: 1 } },
    })

    game.advance()

    expect(status(MANAGER)?.name).toBe(STATUS.SHOW_LEADERBOARD)
    expect(statistiques).not.toHaveBeenCalled()
  })

  it("ends on the podium after the last question, whatever the display mode", async () => {
    const { game, sockets, start, status } = setup(
      createQuizz([createQuestion()]),
    )

    game.definirAffichage("AUCUN")
    await start()
    await answerAll(game, sockets)
    game.advance()

    expect(status(MANAGER)?.name).toBe(STATUS.FINISHED)
    expect(status("alice")).toMatchObject({
      name: STATUS.FINISHED,
      data: { rank: 1 },
    })
  })
})

describe("student result and rank from the database (IQ, SCRUM-36)", () => {
  const twoQuestions = () =>
    createQuizz([createQuestion({ time: 30 }), createQuestion({ time: 30 })])
  const enBase = (
    scores: Record<string, [number, number, number]>,
  ): Map<string, ScoreEnBase> =>
    new Map(
      Object.entries(scores).map(
        ([clientId, [pointsQuestion, total, tempsCumuleMs]]) => [
          clientId,
          { pointsQuestion, total, tempsCumuleMs },
        ],
      ),
    )

  it("shows each student the points, total and rank of the database, the same order as the leaderboard", async () => {
    const { game, sockets, start, status } = setup(twoQuestions(), [
      "Alice",
      "Bob",
      "Carol",
    ])
    const [alice, bob, carol] = sockets
    const scores = vi.fn(() =>
      Promise.resolve(
        enBase({
          alice: [800, 800, 5000],
          bob: [1500, 1500, 2000],
          carol: [800, 800, 5000],
        }),
      ),
    )

    game.setCrochets({ scores })
    await start()
    // Le moteur a reçu d'autres points : la base fait foi.
    game.selectAnswer(alice, [0], { points: 1900, tempsReponseMs: 1000 })
    game.selectAnswer(bob, [0], { points: 10, tempsReponseMs: 1000 })
    game.selectAnswer(carol, [0], { points: 10, tempsReponseMs: 1000 })
    await vi.advanceTimersByTimeAsync(0)

    expect(scores).toHaveBeenCalledWith(0)
    expect(status("bob")?.data).toEqual({
      correct: true,
      message: "game:correct",
      points: 1500,
      myPoints: 1500,
      rank: 1,
      aheadOfMe: null,
    })
    expect(status("alice")?.data).toMatchObject({
      points: 800,
      myPoints: 800,
      rank: 2,
      aheadOfMe: "Bob",
    })
    expect(status("carol")?.data).toMatchObject({ rank: 2 })

    game.advance()

    const leaderboard = status(MANAGER)

    expect(leaderboard?.name).toBe(STATUS.SHOW_LEADERBOARD)
    expect(
      (
        leaderboard?.data as { leaderboard?: Player[] } | undefined
      )?.leaderboard?.map((p) => [p.username, p.points]),
    ).toEqual([
      ["Bob", 1500],
      ["Alice", 800],
      ["Carol", 800],
    ])
  })

  it("counts a penalty from the database as a wrong answer", async () => {
    const { game, sockets, start, status } = setup(twoQuestions())

    game.setCrochets({
      scores: () =>
        Promise.resolve(
          enBase({ alice: [-150, 0, 30_000], bob: [0, 0, 30_000] }),
        ),
    })
    await start()
    game.selectAnswer(sockets[0], [1], { points: -150, tempsReponseMs: 3000 })
    game.advance()
    await vi.advanceTimersByTimeAsync(0)

    expect(status("alice")?.data).toMatchObject({
      correct: false,
      message: "game:wrong",
      points: -150,
      myPoints: 0,
    })
  })

  it("keeps the engine values if the database cannot be read", async () => {
    const { game, sockets, start, status } = setup(twoQuestions())
    const erreur = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined)

    game.setCrochets({
      scores: () => Promise.reject(new Error("base indisponible")),
    })
    await start()
    game.selectAnswer(sockets[0], [0], { points: 1200, tempsReponseMs: 2000 })
    game.selectAnswer(sockets[1], [0], { points: 900, tempsReponseMs: 2000 })
    await vi.advanceTimersByTimeAsync(0)

    expect(status("alice")?.data).toMatchObject({ myPoints: 1200, rank: 1 })
    expect(status("bob")?.data).toMatchObject({ myPoints: 900, rank: 2 })
    expect(erreur).toHaveBeenCalled()
  })

  it("keeps the engine values of a player without participation", async () => {
    const { game, sockets, start, status } = setup(twoQuestions())

    game.setCrochets({
      scores: () => Promise.resolve(enBase({ alice: [700, 700, 4000] })),
    })
    await start()
    game.selectAnswer(sockets[0], [0], { points: 700, tempsReponseMs: 4000 })
    game.advance()
    await vi.advanceTimersByTimeAsync(0)

    expect(status("alice")?.data).toMatchObject({ myPoints: 700, rank: 1 })
    expect(status("bob")?.data).toMatchObject({
      correct: false,
      points: 0,
      myPoints: 0,
      rank: 2,
    })
  })

  it("gives the final rank from the database scores", async () => {
    const quizz = twoQuestions()
    const { game, sockets, start, status, reachAnswers } = setup(quizz)
    let scores = enBase({ alice: [1000, 1000, 3000], bob: [1000, 1000, 3000] })

    game.setCrochets({ scores: () => Promise.resolve(scores) })
    await start()
    game.selectAnswer(sockets[0], [0], { points: 1000, tempsReponseMs: 3000 })
    game.selectAnswer(sockets[1], [0], { points: 1000, tempsReponseMs: 3000 })
    await vi.advanceTimersByTimeAsync(0)
    game.advance()
    game.advance()
    await reachAnswers(quizz.questions[1], false)
    scores = enBase({ alice: [400, 1400, 9000], bob: [400, 1400, 5000] })
    game.selectAnswer(sockets[0], [0], { points: 400, tempsReponseMs: 6000 })
    game.selectAnswer(sockets[1], [0], { points: 400, tempsReponseMs: 2000 })
    await vi.advanceTimersByTimeAsync(0)
    game.advance()

    expect(status("bob")).toMatchObject({
      name: STATUS.FINISHED,
      data: { rank: 1 },
    })
    expect(status("alice")).toMatchObject({
      name: STATUS.FINISHED,
      data: { rank: 2 },
    })
  })
})

describe("final leaderboard (IQ, SCRUM-37)", () => {
  const finir = async (afficher?: boolean) => {
    const ctx = setup(createQuizz([createQuestion()]))

    if (afficher !== undefined) {
      ctx.game.definirClassementFinal(afficher)
    }

    await ctx.start()
    ctx.game.selectAnswer(ctx.sockets[0], [0])
    ctx.game.selectAnswer(ctx.sockets[1], [1])
    await vi.advanceTimersByTimeAsync(0)
    ctx.game.advance()

    return ctx
  }

  it("shows the podium by default, without the hidden flag", async () => {
    const { status } = await finir()

    expect(status(MANAGER)).toEqual({
      name: STATUS.FINISHED,
      data: {
        subject: expect.any(String) as string,
        top: [
          {
            username: "Alice",
            points: expect.any(Number) as number,
            rank: 1,
            oldRank: 1,
          },
          { username: "Bob", points: 0, rank: 2, oldRank: 1 },
        ],
      },
    })
  })

  it("sends places 1 to 9 with the rank before the last question (E6)", async () => {
    const noms = [
      "Alice",
      "Bob",
      "Carol",
      "Dan",
      "Eve",
      "Fay",
      "Gus",
      "Hugo",
      "Ines",
      "Jade",
    ]
    const question = createQuestion({ time: 30 })
    const { game, sockets, start, status, reachAnswers } = setup(
      createQuizz([question, createQuestion({ time: 30 })]),
      noms,
    )

    await start()
    sockets.forEach((socket, index) => {
      game.selectAnswer(socket, [0], {
        points: (10 - index) * 100,
        tempsReponseMs: 1000,
      })
    })
    await vi.advanceTimersByTimeAsync(0)
    game.advance()
    game.advance()
    await reachAnswers(question, false)
    sockets.forEach((socket, index) => {
      game.selectAnswer(socket, [0], {
        points: index === 9 ? 5000 : 0,
        tempsReponseMs: 1000,
      })
    })
    await vi.advanceTimersByTimeAsync(0)
    game.advance()

    const top =
      (status(MANAGER)?.data as { top: unknown[] } | undefined)?.top ?? []

    expect(top).toHaveLength(9)
    expect(top.at(0)).toEqual({
      username: "Jade",
      points: 5100,
      rank: 1,
      oldRank: 10,
    })
    expect(top.at(1)).toEqual({
      username: "Alice",
      points: 1000,
      rank: 2,
      oldRank: 1,
    })
    expect(top.at(8)).toMatchObject({ username: "Hugo", rank: 9, oldRank: 8 })
    expect(status("ines")?.data).toMatchObject({ rank: 10 })
  })

  it("sends no name when the leaderboard is hidden, but keeps each student's rank", async () => {
    const { status } = await finir(false)

    expect(status(MANAGER)?.data).toMatchObject({
      top: [],
      classementMasque: true,
    })
    expect(status("alice")?.data).toMatchObject({
      top: [],
      rank: 1,
      classementMasque: true,
    })
    expect(status("bob")?.data).toMatchObject({ top: [], rank: 2 })
  })
})
