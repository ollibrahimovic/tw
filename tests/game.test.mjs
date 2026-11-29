import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fromTile, toTile, insideRect, TILE_BUILDINGS, rectCenter, walkablePoint } from '../src/grid.ts'
import { cards, deploy, newCampaignGame, newGame, tick, laneRoute, solidBuildings, canDeploy, FLARE_DAMAGE, BEER_FLIGHT, PUDDLE_LIFETIME, TORCH_FLIGHT, FIRE_LIFETIME, SPELL_FLIGHT } from '../src/game.ts'

const fresh = () => newGame(cards.slice(0, 8).map((_, i) => i))
const ready = game => {
  for (const unit of game.units) {
    unit.spawnDelay = 0
    unit.spawnDuration = 0
  }
  return game
}
test('campaign uses fixed stations and spawns escalating enemy waves', () => {
  let g = newCampaignGame([0, 0, 0, 0, 0, 0, 0, 0])
  const station = g.campaign.stations[0]
  g.hype = 10
  g = deploy(g, 0, station.x, station.y)
  assert.equal(g.campaign.stations[0].unitId, g.units[0].id)
  assert.equal(g.units[0].stationId, station.id)
  assert.equal(canDeploy(g, cards[0], station.x, station.y), false, 'an occupied station cannot be reused')
  for (let i = 0; i < 1300; i++) g = tick(g, .05, () => .1)
  assert.equal(g.mode, 'campaign')
  assert.ok(g.campaign.spawned > 0, 'the first wave starts spawning')
  assert.ok(g.units.some(unit => unit.side === 'red'), 'enemy units enter from the far side')
  assert.ok(g.units.some(unit => unit.side === 'blue' && unit.hp > 0), 'stationary defenders remain in the campaign')
  assert.ok(g.units.some(unit => {
    if (unit.side !== 'red') return false
    const baseCard = cards.find(card => card.name === unit.card.name)
    return !!baseCard && unit.hp > baseCard.hp
  }), 'campaign enemies receive extra health')
  assert.equal(g.hp.redFortress, 0, 'campaign has no opposing clubhouse objective')
})
test('campaign starts a high-health boss after the regular wave', () => {
  let g = newCampaignGame([0, 0, 0, 0, 0, 0, 0, 0])
  g.campaign.waveCountdown = 0
  g.campaign.waveTotal = 0
  g = tick(g, .05, () => .1)
  const boss = g.units.find(unit => unit.side === 'red')
  assert.equal(g.campaign.bossSpawned, true)
  assert.equal(boss?.card.name, 'Fanmarsch')
  assert.ok((boss?.hp ?? 0) > cards[20].hp * 2, 'the boss has substantially more health')
})
test('campaign advances to the next wave after the boss is cleared', () => {
  let g = newCampaignGame([0, 0, 0, 0, 0, 0, 0, 0])
  g.campaign.waveCountdown = 0
  g.campaign.waveTotal = 0
  g.campaign.bossSpawned = true
  for (let i = 0; i < 100; i++) g = tick(g, .05, () => .1)
  assert.equal(g.campaign.wave, 2)
  assert.ok(g.campaign.waveCountdown > 59 && g.campaign.waveCountdown <= 60)
})
test('campaign attackers deal one breach hit and disappear at the clubhouse', () => {
  let g = newCampaignGame([0, 0, 0, 0, 0, 0, 0, 0])
  for (let i = 0; i < 2200 && !g.damageEvents.some(event => event.kind === 'building'); i++) {
    g = tick(g, .05, () => .1)
  }
  assert.ok(g.damageEvents.some(event => event.kind === 'building'), 'an attacker reaches the clubhouse')
  assert.ok(g.units.every(unit => unit.side !== 'red' || unit.x > 12 || Math.abs(unit.y - 50) > 6), 'the breaching attacker disappears after its hit')
})
test('campaign attackers damage defenders without stopping their march', () => {
  let g = newCampaignGame([0, 0, 0, 0, 0, 0, 0, 0])
  const station = g.campaign.stations[1]
  g.hype = 10
  g = deploy(g, 0, station.x, station.y)
  const defender = g.units[0]
  const startHp = defender.hp
  const defenderId = defender.id
  for (let i = 0; i < 1300 && !g.units.some(unit => unit.side === 'red'); i++) g = tick(g, .05, () => .1)
  const attacker = g.units.find(unit => unit.side === 'red')
  assert.ok(attacker, 'a campaign attacker spawned')
  attacker.x = defender.x
  attacker.y = defender.y
  attacker.routeIndex = 0
  attacker.cooldown = 0
  const attackerId = attacker.id
  g = tick(g, .05, () => .1)
  const nextDefender = g.units.find(unit => unit.id === defenderId)
  assert.ok(nextDefender && nextDefender.hp < startHp, 'a passing enemy damages a stationed defender')
  const nextAttacker = g.units.find(unit => unit.id === attackerId)
  assert.ok(nextAttacker && (nextAttacker.routeIndex > 0 || nextAttacker.x !== defender.x || nextAttacker.y !== defender.y), 'the attacking enemy continues along its route')
})
test('AI rotates its deck and does not repeat the same card directly', () => {
  let g = newGame([], [9, 0])
  g.aiHype = 99
  const played = []
  for (let i = 0; i < 4; i++) {
    g.aiClock = 0
    g = tick(g, .01)
    played.push(g.log[0])
  }
  assert.deepEqual(played, [
    'KiezKalle: Leuchtrakete',
    'KiezKalle: Der Ultra',
    'KiezKalle: Leuchtrakete',
    'KiezKalle: Der Ultra',
  ])
})
test('AI does not target a destroyed pub with rockets', () => {
  let g = newGame([], [9])
  g.aiHype = 99
  g.hp.bluePubOne = 0
  g.aiClock = 0
  g = tick(g, .01)
  assert.equal(g.spells.length, 1)
  assert.notDeepEqual(
    { x: g.spells[0].x, y: g.spells[0].y },
    rectCenter(TILE_BUILDINGS.bluePubOne),
  )
})
test('arena Ultras engage each other instead of running through each other', () => {
  let g = newGame([0], [0], true, [0])
  g.hype = 99
  g.redHype = 99
  g = deploy(g, 0, 30, 22, 'blue')
  g = deploy(g, 0, 70, 22, 'red')
  for (let i = 0; i < 180; i++) g = tick(g, .05, () => .1)
  assert.ok(g.units.every(unit => unit.card.name === 'Der Ultra'), 'both sides spawned Ultras')
  assert.ok(g.units.every(unit => unit.hp < cards[0].hp), 'the Ultras exchanged melee damage')
  assert.ok(g.units.every(unit => unit.state === 'attack' || unit.state === 'siege'), 'the Ultras did not simply pass through')
})
test('campaign deployments use copied card data while arena keeps base cards', () => {
  const arena = deploy(newGame([0]), 0, 30, 22)
  const campaign = newCampaignGame([0])
  campaign.hype = 10
  const station = campaign.campaign.stations[0]
  const campaignUnit = deploy(campaign, 0, station.x, station.y).units[0]
  assert.equal(arena.units[0].card, cards[0])
  assert.notEqual(campaignUnit.card, cards[0])
  assert.equal(campaignUnit.card.name, cards[0].name)
})
test('Nachwuchs deploys fifteen tiny fast units with the configured stats', () => {
  const g = deploy(newGame([21]), 0, 30, 22)
  assert.equal(g.units.length, 15)
  assert.ok(g.units.every(unit => unit.card.name === 'Nachwuchs'))
  assert.ok(g.units.every(unit => unit.hp === 35 && unit.card.damage === 10 && unit.card.speed === 5 && unit.card.range === 1))
  assert.ok(g.units.every(unit => unit.spawnDelay === 0))
  assert.equal(new Set(g.units.map(unit => unit.x)).size, 3)
  assert.equal(new Set(g.units.map(unit => unit.y)).size, 5)
})
test('Nachwuchs keeps the lane matching its side of the central route', () => {
  const g = deploy(newGame([21]), 0, 30, 50)
  assert.ok(g.units.every(unit => unit.lane === (unit.y < 49 ? 0 : 1)))
})
test('spawning units can already be damaged before becoming active', () => {
  let g = deploy(newGame([21]), 0, 30, 22)
  g.aiClock = 10000
  g.units[0].spawnDelay = 1
  g.spells.push({ id: 900, type: 'signal', side: 'red', x: g.units[0].x, y: g.units[0].y, fromX: 95, fromY: 50, age: 1.8 })
  const targetId = g.units[0].id
  const hp = g.units[0].hp
  g = tick(g, .01)
  const target = g.units.find(unit => unit.id === targetId)
  assert.ok(!target || target.hp < hp)
})
test('building footprints reject deployment, but allow spells and destroyed buildings', () => {
  const g = fresh()
  assert.equal(canDeploy(g, cards[0], 24, 13), false)
  const pub = rectCenter(TILE_BUILDINGS.bluePubOne)
  assert.equal(canDeploy(g, cards[16], pub.x, pub.y), false)
  assert.equal(canDeploy(g, cards[8], 24, 13), true)
  g.hp.bluePubOne = 0
  assert.equal(canDeploy(g, cards[0], 24, 13), true)
})

test('units detour around friendly pubs on both sides without getting stuck', () => {
  for (const side of ['blue', 'red']) {
    let g = deploy(fresh(), 0, side === 'blue' ? 12 : 88, 13, side)
    g.aiClock = 10000
    g.units[0].hp = 100000
    for (let i = 0; i < 400; i++) {
      g = tick(g, .05)
      for (const b of solidBuildings(g)) {
        assert.equal(insideRect(g.units[0], b.rect), false)
      }
    }
    assert.ok(side === 'blue' ? g.units[0].x > 40 : g.units[0].x < 60, 'must make forward progress')
  }
})

test('crowd separation and long movement ticks cannot leave units inside buildings', () => {
  let g = deploy(fresh(), 0, 12, 13)
  g.aiClock = 10000
  g.units[0].hp = 100000
  g.units.push({ ...g.units[0], id: 1000, x: 30, y: 13 })
  for (let i = 0; i < 44; i++) {
    g = tick(g, .23)
    for (const u of g.units) for (const b of solidBuildings(g)) {
      assert.equal(insideRect(u, b.rect), false)
    }
  }
})
test('deployment spends hype, rotates hand and rejects enemy territory', () => {
  const g = fresh()
  assert.equal(deploy(g, 0, 70, 40), g)
  const next = deploy(g, 0, 30, 31)
  assert.equal(next.hype, 4)
  assert.deepEqual(next.queue, [1, 2, 3, 4, 5, 6, 7, 0])
  assert.equal(next.units.length, 1)
  assert.equal(g.units.length, 0)
  assert.equal(deploy(next, 0, 30, 31), next)
  const unlocked = deploy({ ...fresh(), hp: { ...fresh().hp, redPubOne: 0 } }, 0, 70, 20)
  assert.equal(unlocked.units.length, 1)
  assert.equal(unlocked.units[0].routeIndex, 2)
})
test('beer stalls decay, spawn cup throwers and can be attacked as buildings', () => {
  let g = newGame([16])
  g.aiClock = 10000
  g = deploy(g, 0, 30, 31)
  assert.equal(g.structures.length, 1)
  assert.equal(g.structures[0].hp, 600)
  assert.equal(g.units.length, 1, 'beer stall deploys its first cup thrower immediately')
  for (let i = 0; i < 99; i++) g = tick(g, .05)
  assert.ok(g.structures[0].hp < 600)
  assert.equal(g.units.length, 1)
  g = tick(g, .05)
  assert.equal(g.units.length, 2)
  g.units = []
  const enemy = { ...deploy(newGame([0]), 0, 30, 31).units[0], id: 900, side: 'red', x: 33, y: 31, cooldown: 0 }
  g.units.push(enemy)
  const hp = g.structures[0].hp
  g = tick(g, .05)
  assert.ok(g.structures[0].hp < hp)
})
test('beer stall spawns exit toward own side and choose the nearest lane', () => {
  const g = deploy(newGame([16]), 0, 30, 47)
  assert.equal(g.structures.length, 1)
  assert.equal(g.units[0].lane, 0, 'the ninth field is closer to the left lane')
  assert.ok(g.units[0].x < g.structures[0].x, 'blue units leave through the lower side of the stall')
})
test('sausage stalls spawn an aggressive vendor when destroyed', () => {
  let g = newGame([18])
  g.aiClock = 10000
  g = deploy(g, 0, 30, 31)
  g.structures[0].hp = 0
  g = tick(g, .05)
  assert.equal(g.structures.length, 0)
  assert.equal(g.units.length, 1)
  assert.equal(g.units[0].card.name, 'Würstchenverkäufer')
  assert.equal(g.units[0].card.damage, 92)
})
test('sausage stalls lose health on their own over time', () => {
  let g = newGame([18])
  g.aiClock = 10000
  g = deploy(g, 0, 30, 31)
  const hp = g.structures[0].hp
  g = tick(g, 1)
  assert.equal(g.structures[0].hp, hp - 30)
})
test('sausage sellers leave short-lived sausage drops while moving', () => {
  let g = newGame([18])
  g.aiClock = 10000
  g = deploy(g, 0, 30, 31)
  g.structures[0].hp = 0
  g = tick(g, .05)
  g = tick(g, .2)
  assert.ok(g.sausages.length > 0)
  g.units[0].hp = 0
  for (let i = 0; i < 50; i++) g = tick(g, .05)
  assert.equal(g.sausages.length, 0)
})
test('flitzer chooses the nearest target by distance and keeps moving toward it', () => {
  let g = newGame([19])
  g.aiClock = 10000
  g = deploy(g, 0, 30, 31)
  g.units.push({ ...deploy(newGame([0]), 0, 30, 31).units[0], id: 900, side: 'red', x: 31, y: 31, cooldown: 100 })
  ready(g)
  const x = g.units[0].x
  g = tick(g, .05)
  assert.equal(g.units[0].targetId, 900)
  assert.equal(g.units[0].state, 'attack')
  assert.equal(g.units[0].x, x, 'an in-range target does not require movement')
})
test('nearby enemy units are distracted by the flitzer', () => {
  let g = newGame([19])
  g.aiClock = 10000
  g = deploy(g, 0, 30, 31)
  const enemy = deploy(newGame([0]), 0, 30, 31).units[0]
  g.units.push({ ...enemy, id: 900, side: 'red', x: 35, y: 31, cooldown: 100 })
  ready(g)
  g = tick(g, .05)
  assert.equal(g.units.find(u => u.id === 900)?.targetId, g.units[0].id)
})
test('units cross bridges and attack the correct enemy fortress after an outpost falls', () => {
  let g = fresh()
  g.hp.redPubOne = 0
  g.aiClock = 10000
  g = deploy(g, 3, 30, 20)
  g.units[0].hp = 100000
    for (let i = 0; i < 1400; i++) {
    g = tick(g, .05)
    for (const u of g.units) if (u.x > 45 && u.x < 56) assert.ok(Math.abs(u.y - laneRoute('blue', 0)[0].y) < 1)
  }
  assert.ok(g.hp.redFortress < 3000)
  assert.equal(g.hp.blueFortress, 2400)
})
test('fortress destruction holds the final arena for one second before ending', () => {
  let g = fresh()
  g.hp.redFortress = 0
  g = tick(g, .05)
  assert.equal(g.result, null)
  assert.equal(g.endingResult, 'DERBYSIEG!')
  for (let i = 0; i < 59; i++) g = tick(g, .05)
  assert.equal(g.result, null)
  g = tick(g, .05)
  assert.equal(g.result, 'DERBYSIEG!')
  assert.equal(tick(g, 1), g)
})
test('timeout uses outposts and supports draws', () => {
  const finish = game => {
    let result = game
    result.aiClock = 10000
    for (let i = 0; i < 601; i++) result = tick(result, .05)
    return result
  }
  const draw = fresh()
  draw.time = .01
  assert.equal(finish(draw).result, 'UNENTSCHIEDEN')
  const win = fresh()
  win.time = .01
  win.hp.redPubOne = 0
  assert.equal(finish(win).result, 'DERBYSIEG!')
  const loss = fresh()
  loss.time = .01
  loss.hp.bluePubOne = 0
  loss.hp.bluePubTwo = 0
  assert.equal(finish(loss).result, 'NIEDERLAGE')
})
test('regulation ends immediately on an outpost lead, while a tie starts sudden death', () => {
  const win = fresh()
  win.time = .01
  win.hp.redPubOne = 0
  const finished = tick(win, .05)
  assert.equal(finished.result, 'DERBYSIEG!')
  assert.equal(finished.overtime, 0)

  const tie = fresh()
  tie.time = .01
  const suddenDeath = tick(tie, .05)
  assert.equal(suddenDeath.result, null)
  assert.ok(suddenDeath.overtime > 0)
})
test('full match stays bounded, AI uses both lanes, finale regenerates faster', () => {
  let seed = 12
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  let g = fresh()
  const lanes = new Set()
  for (let i = 0; i < 3601; i++) {
    g = tick(g, .05, random)
    g.units.forEach(u => lanes.add(u.lane))
    assert.ok(g.hype >= 0 && g.hype <= 10 && g.aiHype >= 0 && g.aiHype <= 10)
    assert.ok(g.units.every(u => Number.isFinite(u.x) && u.hp > 0))
  }
  assert.ok(g.result)
  assert.equal(lanes.size, 2)
  const end = fresh()
  end.time = 50
  assert.ok(tick(end, 1).hype > tick(fresh(), 1).hype)
})

test('both sides and both lanes must clear their pub and traverse its checkpoint', () => {
  for (const side of ['blue', 'red']) for (const lane of [0, 1]) {
    let g = fresh()
    g.aiClock = 10000
    g = deploy(g, 2, 30, lane === 0 ? 31 : 66)
    const u = g.units[0]
    u.side = side
    u.x = side === 'blue' ? 30 : 70
    u.hp = 100000
    u.cooldown = 10000
    const enemy = side === 'blue' ? 'red' : 'blue'
    const pubKey = `${enemy}Pub${lane === 0 ? 'One' : 'Two'}`
    for (let i = 0; i < 900; i++) g = tick(g, .05)
    assert.ok(g.units[0].routeIndex <= 3, 'living pub blocks forward travel')
    assert.equal(g.hp[`${enemy}Fortress`], 2400)
    g.hp[pubKey] = 0
    g.units[0].cooldown = 0
    const checkpoints = new Set()
    for (let i = 0; i < 700; i++) {
      const previous = g.units[0]
      g = tick(g, .05)
      const next = g.units[0]
      if (next.routeIndex > previous.routeIndex) {
        const p = laneRoute(side, lane)[previous.routeIndex]
        assert.ok(Math.hypot(next.x - p.x, next.y - p.y) < .001)
        checkpoints.add(previous.routeIndex)
      }
    }
    assert.ok(checkpoints.has(3), 'must pass destroyed pub before fortress attack')
    assert.ok(g.hp[`${enemy}Fortress`] < 3000)
  }
})

test('rooftop bengalos deal damage on impact, splash enemies and respect cooldown', () => {
  let g = deploy(fresh(), 0, 30, 31)
  g.aiClock = 10000
  // Stationary targets outside the solid pub, spaced beyond crowd separation.
  Object.assign(g.units[0], { x: 74, y: 21, routeIndex: 2, cooldown: 100, card: { ...cards[0], speed: 0 } })
  g.units.push({ ...g.units[0], id: 900, x: 74, y: 24.5 })
  g.units.push({ ...g.units[0], id: 901, x: 80, y: 13, side: 'red' })
  ready(g)
  const original = g
  g = tick(g, .05)
  assert.equal(g.flares.length, 1)
  assert.equal(g.flares[0].source, 'redPubOne')
  assert.equal(g.units[1].hp, cards[0].hp, 'no instant tower damage')
  g = tick(g, .3)
  assert.equal(g.flares.length, 1, 'no second throw during cooldown')
  assert.equal(g.units[1].hp, cards[0].hp)
  g = tick(g, .35)
  assert.equal(g.flares.length, 0)
  assert.equal(g.impacts.length, 1)
  assert.deepEqual(g.units.slice(0, 2).map(u => u.hp).sort((a, b) => a - b), [cards[0].hp - FLARE_DAMAGE, cards[0].hp - 15])
  assert.equal(g.units[2].hp, cards[0].hp, 'friendly units are unaffected')
  assert.equal(original.units[1].hp, cards[0].hp, 'prior simulation state is immutable')
  g.hp.redPubOne = 0
  for (let i = 0; i < 8; i++) g = tick(g, .05)
  assert.ok(g.flares.every(flare => flare.source !== 'redPubOne'), 'destroyed pub cannot throw')
  assert.ok(g.flares.some(flare => flare.source === 'redFortress'), 'activated gatling reaches attackers near the fallen pub')
})

test('clubhouse gatling activates only after an own pub falls and rockets damage on impact', () => {
  for (const side of ['blue', 'red']) {
    let g = deploy(newGame([0]), 0, 30, 22)
    g.aiClock = 10000
    for (const key of ['bluePubOne', 'bluePubTwo', 'redPubOne', 'redPubTwo']) g.buildingCooldown[key] = 100
    Object.assign(g.units[0], { side: side === 'blue' ? 'red' : 'blue', x: side === 'blue' ? 12 : 88, y: 50, hp: 1000, card: { ...cards[0], speed: 0, damage: 0 } })
    ready(g)
    g = tick(g, .05)
    assert.equal(g.flares.length, 0)
    assert.equal(g.units[0].hp, 1000)
    g.hp[`${side === 'blue' ? 'red' : 'blue'}PubOne`] = 0
    g = tick(g, .05)
    assert.equal(g.flares.length, 0, 'enemy pub falling does not activate this clubhouse')
    g.hp[`${side}PubTwo`] = 0
    for (let i = 0; i < 8; i++) g = tick(g, .05)
    assert.equal(g.flares[0].source, `${side}Fortress`)
    assert.equal(g.units[0].hp, 1000, 'rocket must travel before damage')
    for (let i = 0; i < 28; i++) g = tick(g, .05)
    assert.equal(g.units[0].hp, 970)
    assert.ok(g.flares.length > 0, 'gatling continues firing')
    g.hp[`${side}Fortress`] = 0
    g.flares = []
    g = tick(g, .05)
    assert.equal(g.flares.length, 0, 'destroyed clubhouse cannot fire')
  }
})

test('pub guards fire when an enemy has crossed the bridge', () => {
  for (const side of ['blue', 'red']) {
    const bridgeSide = side === 'blue' ? { x: 4, y: 17 } : { x: 4, y: 14 }
    const p = fromTile(bridgeSide)
    let g = deploy(fresh(), 0, p.x, p.y, side)
    g.aiClock = 10000
    Object.assign(g.units[0], {
      side: side === 'blue' ? 'red' : 'blue',
      x: p.x,
      y: p.y,
      hp: 1000,
      card: { ...cards[0], speed: 0, damage: 0 },
    })
    ready(g)
    g = tick(g, .05)
    assert.ok(g.flares.some(flare => flare.source === `${side}PubOne`), `${side} pub should fire across the bridge`)
  }
})

test('troops keep the nearer building objective instead of switching to a farther enemy', () => {
  let g = deploy(fresh(), 0, 30, 31)
  g.aiClock = 10000
  Object.assign(g.units[0], { x: 78, y: 26, routeIndex: 2, hp: 10000 })
  g.units.push({ ...g.units[0], id: 900, side: 'red', x: 73, y: 38, hp: 80, cooldown: 100, card: { ...cards[0], speed: 0, damage: 0 } })
  ready(g)
  const before = Math.hypot(78 - 79.6875, 26 - 19.444444444444443)
  g = tick(g, .05)
  assert.equal(g.units[0].targetId, undefined)
  assert.equal(g.units[0].goalBuilding, 'redPubOne')
  assert.ok(g.hp.redPubOne < 1200, 'nearest building objective can be attacked without switching targets')
  for (let i = 0; i < 80 && g.units.some(u => u.id === 900); i++) g = tick(g, .05)
  assert.ok(g.units.some(u => u.id === 900), 'farther enemy is not selected as a distraction')
  assert.equal(g.units[0].routeIndex, 2, 'pursuit does not skip lane checkpoints')
  for (let i = 0; i < 80; i++) g = tick(g, .05)
  assert.equal(g.units[0].targetId, undefined)
  assert.ok(g.hp.redPubOne < 1200, 'unit returns to its pub objective')
})

test('pursuit crosses the canal through a bridge instead of cutting through water', () => {
  let g = deploy(fresh(), 0, 30, 22)
  g.aiClock = 10000
  Object.assign(g.units[0], { x: 42, y: 40, routeIndex: 0, hp: 10000 })
  g.units.push({ ...g.units[0], id: 900, side: 'red', x: 58, y: 40, hp: 10000, cooldown: 100, card: { ...cards[0], speed: 0, damage: 0 } })
  ready(g)
  let crossed = false
  for (let i = 0; i < 200; i++) {
    g = tick(g, .05)
    const u = g.units[0]
    const tile = toTile(u)
    if (tile.y > 14.5 && tile.y < 16.5) {
      crossed = true
      assert.ok(walkablePoint(u), 'pursuit stays on the bridge')
    }
  }
  assert.ok(crossed)
  assert.ok(g.units.find(u => u.id === 900).hp < 10000, 'enemy across river is engaged')
})

test('units expose their upward-facing back and Ultra hits create a blood splash', () => {
  let g = deploy(fresh(), 0, 30, 22)
  g.aiClock = 10000
  ready(g)
  g = tick(g, .1)
  assert.equal(g.units[0].facingBack, true)
  g.units.push({ ...g.units[0], id: 900, side: 'red', x: g.units[0].x + 1, y: g.units[0].y, hp: 1000 })
  g = tick(g, .05)
  // A nearby enemy must interrupt a building march in the arena.
  assert.ok(g.blood.length > 0)
})

test('nearby units spread sideways instead of occupying the same spot', () => {
  let g = deploy(fresh(), 0, 30, 22)
  g.aiClock = 10000
  g.units.push({ ...g.units[0], id: 900, x: 30, y: 22, side: 'red', hp: 1000 })
  ready(g)
  for (let i = 0; i < 20; i++) g = tick(g, .05)
  const a = g.units.find(u => u.id !== 900)
  const b = g.units.find(u => u.id === 900)
  assert.ok(a && b)
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 3.1)
  assert.ok(Math.abs(a.y - b.y) > 1, 'units choose visible side-by-side positions')
})

test('side-by-side units continue past each other instead of deadlocking', () => {
  let g = deploy(fresh(), 0, 30, 22)
  g = deploy(g, 1, 30, 22)
  g.aiClock = 10000
  for (let i = 0; i < 80; i++) g = tick(g, .05)
  assert.ok(g.units.every(u => u.x > 35), 'both units continue along the lane')
  assert.ok(Math.abs(g.units[0].y - g.units[1].y) > 1, 'the formation keeps a visible side offset')
})

test('new spell cards fly to their target and new unit cards deploy groups', () => {
  let smoke = deploy(newGame([8]), 0, 70, 22)
  assert.equal(smoke.spells[0].type, 'smoke')
  assert.equal(smoke.spells[0].fromX, 5)
  assert.equal(smoke.spells[0].fromY, 50)
  assert.equal(smoke.units.length, 0)
  let signal = deploy(newGame([9]), 0, 84, 13)
  signal.units.push({ ...deploy(newGame([0]), 0, 30, 22).units[0], id: 900, side: 'red', x: 84, y: 13, hp: 1000 })
  signal = tick(signal, 1.85)
  assert.ok(signal.units[0].hp < 1000, 'leuchtrakete damages after flight')
  assert.ok(signal.hp.redPubOne < 1200 || signal.hp.redPubTwo < 1200 || signal.hp.redFortress < 3000, 'leuchtrakete can damage buildings')
  assert.ok(deploy(newGame([14]), 0, 30, 22).units.length === 4, 'Auswärtsblock deploys as a group')
  assert.ok(deploy(newGame([15]), 0, 30, 22).units.length === 3, 'Pyro-Trupp deploys as a group')
})

test('group spawns are staggered instead of appearing all at once', () => {
  let g = deploy(newGame([14]), 0, 30, 22)
  assert.deepEqual(g.units.map(unit => unit.spawnDelay), [1, 1.16, 1.32, 1.48])
  assert.equal(g.units.length, 4, 'all group members are placed immediately')
  const waitingPosition = { x: g.units[1].x, y: g.units[1].y }
  g = tick(g, .1)
  assert.equal(g.units.filter(unit => (unit.spawnDelay ?? 0) <= 0).length, 0)
  assert.deepEqual({ x: g.units[1].x, y: g.units[1].y }, waitingPosition, 'waiting members stay at their deployment point')
  g = tick(g, .9)
  assert.equal(g.units.filter(unit => (unit.spawnDelay ?? 0) <= 0).length, 1)
  g = tick(g, .48)
  assert.equal(g.units.filter(unit => (unit.spawnDelay ?? 0) <= 0).length, 4)
})

test('tanks have a longer deployment wait than regular units', () => {
  const regular = deploy(newGame([0]), 0, 30, 22).units[0]
  const tank = deploy(newGame([20]), 0, 30, 22).units[0]
  assert.equal(regular.spawnDelay, 1)
  assert.equal(tank.spawnDelay, 2)
})

test('Fanmarsch ignores enemy units and only deals light damage to buildings', () => {
  let g = deploy(newGame([20]), 0, 30, 31)
  g.aiClock = 10000
  for (const key of ['bluePubOne', 'bluePubTwo', 'redPubOne', 'redPubTwo']) g.buildingCooldown[key] = 100
  const tank = g.units[0]
  Object.assign(tank, { x: 78, y: 13, routeIndex: 2, hp: cards[20].hp })
  g.units.push({ ...tank, id: 900, side: 'red', x: 79, y: 13, hp: 1000, cooldown: 100, card: { ...cards[0], speed: 0, damage: 999 } })
  ready(g)
  const enemyHp = g.units[1].hp
  const pubHp = g.hp.redPubOne
  g = tick(g, .05)
  assert.equal(g.units.find(unit => unit.id === 900)?.hp, enemyHp)
  assert.equal(g.units[0].targetId, undefined)
  assert.equal(g.hp.redPubOne, pubHp - cards[20].damage)
})

test('faster friendly units stay behind the Fanmarsch unless distracted', () => {
  let g = deploy(newGame([0]), 0, 30, 22)
  g.aiClock = 10000
  for (const key of ['bluePubOne', 'bluePubTwo', 'redPubOne', 'redPubTwo']) g.buildingCooldown[key] = 100
  const follower = g.units[0]
  Object.assign(follower, { x: 64, y: 22, routeIndex: 2, hp: 10000 })
  g.units.push({
    ...follower,
    id: 900,
    x: 72,
    y: 22,
    card: cards[20],
    hp: cards[20].hp,
    cooldown: 100,
    targetId: undefined,
  })
  ready(g)
  for (let i = 0; i < 120; i++) {
    g = tick(g, .05)
    const fast = g.units.find(unit => unit.id === follower.id)
    const tank = g.units.find(unit => unit.id === 900)
    if (!fast || !tank) break
    assert.ok(fast.x < tank.x + 4, 'the faster unit must not pass the banner')
  }
})

test('the formation advances once the Fanmarsch reaches a building', () => {
  let g = deploy(newGame([0]), 0, 30, 22)
  g.aiClock = 10000
  for (const key of ['bluePubOne', 'bluePubTwo', 'redPubOne', 'redPubTwo']) g.buildingCooldown[key] = 100
  const follower = g.units[0]
  Object.assign(follower, { x: 60, y: 22, routeIndex: 2, hp: 10000 })
  g.units.push({
    ...follower,
    id: 900,
    x: 78,
    y: 13,
    card: cards[20],
    hp: cards[20].hp,
    cooldown: 100,
    targetId: undefined,
  })
  ready(g)
  g = tick(g, .05)
  assert.ok(g.units[0].x > 60.15, 'the follower should use its own speed after the tank stops')
})

test('smoke bomb heavily slows and lightly damages enemy troops', () => {
  let g = deploy(newGame([8]), 0, 70, 22)
  g.aiClock = 10000
  const enemy = { ...deploy(newGame([0]), 0, 30, 22).units[0], id: 900, side: 'red', x: 70, y: 22, hp: 1000, cooldown: 100 }
  g.units.push(enemy)
  ready(g)
  g = tick(g, .5)
  assert.equal(g.units[0].hp, 1000, 'smoke bomb has no effect before landing')
  g = tick(g, SPELL_FLIGHT + .05)
  assert.ok(g.units[0].hp < 1000, 'smoke bomb deals light area damage')
  const afterLandingX = g.units[0].x
  g = tick(g, .5)
  assert.ok(Math.abs(g.units[0].x - afterLandingX) < 1.5, 'smoke bomb strongly slows movement')
})

test('beer flies before damaging a unit, leaves a puddle and expires without repeated damage', () => {
  let g = deploy(fresh(), 2, 30, 45)
  g.aiClock = 10000
  for (const key of ['bluePubOne', 'bluePubTwo', 'redPubOne', 'redPubTwo']) g.buildingCooldown[key] = 100
  g.units.push({ ...g.units[0], id: 900, side: 'red', x: 35, cooldown: 100, card: { ...cards[0], speed: 0 }, hp: 430 })
  ready(g)
  g = tick(g, .05)
  assert.equal(g.beers.length, 1)
  assert.equal(g.units[1].hp, 430)
  g.units[0].cooldown = 100
  const launched = g
  g = tick(g, BEER_FLIGHT / 2)
  assert.equal(g.units[1].hp, 430)
  assert.equal(g.puddles.length, 0)
  g = tick(g, BEER_FLIGHT / 2)
  assert.equal(g.beers.length, 0)
  assert.equal(g.units[1].hp, 430 - cards[2].damage)
  assert.equal(g.puddles.length, 1)
  assert.equal(launched.puddles.length, 0)
  g = tick(g, PUDDLE_LIFETIME - .1)
  assert.equal(g.puddles.length, 1)
  g = tick(g, .11)
  assert.equal(g.puddles.length, 0)
  assert.equal(g.units[1].hp, 430 - cards[2].damage)
})

test('beer also impacts buildings and safely lands if a unit target disappears', () => {
  let g = deploy(fresh(), 2, 30, 31)
  g.aiClock = 10000
  Object.assign(g.units[0], { x: 70, y: 13, routeIndex: 2 })
  ready(g)
  g = tick(g, .05)
  assert.equal(g.beers[0].target, 'redPubOne')
  assert.equal(g.hp.redPubOne, 1200)
  g = tick(g, BEER_FLIGHT)
  assert.equal(g.hp.redPubOne, 1200 - cards[2].damage)
  assert.equal(g.puddles.length, 1)
  g.beers = [{ id: 999, fromX: 30, fromY: 30, x: 40, y: 40, target: 9999, age: 0, damage: 35 }]
  g = tick(g, BEER_FLIGHT)
  assert.ok(g.puddles.some(p => p.id === 999 && p.x === 40 && p.y === 40))
})

test('ranged units can target enemies on the bridge', () => {
  for (const cardIndex of [2, 7]) {
    let g = deploy(newGame([cardIndex]), 0, 30, 45)
    g.aiClock = 10000
    const attacker = g.units[0]
    Object.assign(attacker, { x: 48, y: 20, routeIndex: 0, cooldown: 0 })
    g.units.push({ ...attacker, id: 900, side: 'red', x: 52, y: 20, hp: 1000, cooldown: 100, card: { ...cards[0], speed: 0 } })
    ready(g)
    g = tick(g, .05)
    const projectile = cardIndex === 2 ? g.beers[0] : g.torches[0]
    assert.equal(projectile?.target, 900, `${cards[cardIndex].name} targets a bridge unit`)
  }
})

test('beer throwers can throw over the central fence', () => {
  let g = deploy(newGame([2]), 0, 30, 45)
  g.aiClock = 10000
  const attacker = g.units[0]
  Object.assign(attacker, { x: 45, y: 20, routeIndex: 0, cooldown: 0 })
  g.units.push({ ...attacker, id: 900, side: 'red', x: 55, y: 20, hp: 1000, cooldown: 100, card: { ...cards[0], speed: 0 } })
  ready(g)
  g = tick(g, .05)
  assert.equal(g.beers[0]?.target, 900)
})

test('pyro throws before impact, applies enemy-only splash and leaves temporary ground fire', () => {
  let g = deploy(newGame([7, 0, 1, 2, 3, 4, 5, 6]), 0, 30, 45)
  g.aiClock = 10000
  for (const key of ['bluePubOne', 'bluePubTwo', 'redPubOne', 'redPubTwo']) g.buildingCooldown[key] = 100
  const stationary = { ...g.units[0], cooldown: 100, hp: 1000, card: { ...cards[0], speed: 0 } }
  g.units.push({ ...stationary, id: 900, side: 'red', x: 38, y: 45 })
  g.units.push({ ...stationary, id: 901, side: 'red', x: 39, y: 47 })
  g.units.push({ ...stationary, id: 902, side: 'blue', x: 38, y: 47 })
  ready(g)
  g = tick(g, .05)
  assert.equal(g.torches.length, 1)
  assert.equal(g.units[1].hp, 1000)
  g.units[0].cooldown = 100
  const original = g
  g = tick(g, TORCH_FLIGHT / 2)
  assert.equal(g.fires.length, 0)
  assert.equal(g.units[1].hp, 1000)
  g = tick(g, TORCH_FLIGHT / 2)
  assert.equal(g.torches.length, 0)
  assert.equal(g.units[1].hp, 1000 - cards[7].damage)
  assert.equal(g.units[2].hp, 1000 - cards[7].damage * .6)
  assert.equal(g.units[3].hp, 1000)
  assert.equal(g.fires.length, 1)
  assert.equal(original.fires.length, 0)
  g = tick(g, FIRE_LIFETIME - .1)
  assert.equal(g.fires.length, 1)
  assert.equal(g.units[1].hp, 1000 - cards[7].damage, 'ground fire is a visual afterburn')
  g = tick(g, .11)
  assert.equal(g.fires.length, 0)
})

test('pyro torch hits buildings after flight and still lands if the thrower dies', () => {
  let g = deploy(newGame([7, 0, 1, 2, 3, 4, 5, 6]), 0, 30, 31)
  g.aiClock = 10000
  Object.assign(g.units[0], { x: 73, y: 13, routeIndex: 2 })
  ready(g)
  g = tick(g, .05)
  assert.equal(g.torches[0].target, 'redPubOne')
  assert.equal(g.hp.redPubOne, 1200)
  g.units = []
  g = tick(g, TORCH_FLIGHT)
  assert.equal(g.hp.redPubOne, 1200 - cards[7].damage)
  assert.equal(g.fires.length, 1)
  assert.equal(g.fires[0].x, rectCenter(TILE_BUILDINGS.redPubOne).x)
  assert.equal(g.fires[0].y, rectCenter(TILE_BUILDINGS.redPubOne).y)
  assert.equal(newGame([0,1,2,3,4,5,6,7]).fires.length, 0)
})
