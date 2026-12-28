import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'

const WIDTH = 960
const HEIGHT = 600
const TANK_SIZE = 44
const BULLET_SPEED = 9
const PLAYER_SPEED = 4
const ENEMY_SPEED = 1.35

const DIFFICULTY_SETTINGS = {
  easy: {
    label: 'EASY',
    enemySpeed: 0.62,
    enemyFireDelay: 1.8,
    enemyBulletSpeed: 0.72,
    playerLives: 5,
    startingEnemies: 2,
    maxEnemies: 6,
    armoredWave: 7,
    armoredChance: 0.05,
  },
  normal: {
    label: 'NORMAL',
    enemySpeed: 1,
    enemyFireDelay: 1,
    enemyBulletSpeed: 1,
    playerLives: 3,
    startingEnemies: 4,
    maxEnemies: 8,
    armoredWave: 4,
    armoredChance: 0.34,
  },
  hard: {
    label: 'HARD',
    enemySpeed: 1.42,
    enemyFireDelay: 0.58,
    enemyBulletSpeed: 1.32,
    playerLives: 2,
    startingEnemies: 6,
    maxEnemies: 12,
    armoredWave: 2,
    armoredChance: 0.8,
  },
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

function makePlayer() {
  return {
    x: WIDTH / 2,
    y: HEIGHT - 70,
    angle: -Math.PI / 2,
    radius: TANK_SIZE / 2,
    cooldown: 0,
  }
}

function makeEnemy(index, wave, difficulty) {
  const settings = DIFFICULTY_SETTINGS[difficulty]
  const side = index % 4
  const margin = 70
  const positions = [
    { x: margin, y: margin },
    { x: WIDTH - margin, y: margin },
    { x: margin, y: HEIGHT / 2 },
    { x: WIDTH - margin, y: HEIGHT / 2 },
  ]
  const point = positions[side]
  return {
    ...point,
    angle: Math.PI / 2,
    radius: TANK_SIZE / 2,
    cooldown: (30 + Math.random() * 80) * settings.enemyFireDelay,
    speed: (ENEMY_SPEED + wave * 0.08) * settings.enemySpeed,
    health: wave >= settings.armoredWave && Math.random() < settings.armoredChance ? 2 : 1,
    flash: 0,
  }
}

function makeObstacles() {
  return [
    { x: 190, y: 155, w: 120, h: 34 },
    { x: 650, y: 155, w: 120, h: 34 },
    { x: 420, y: 210, w: 120, h: 34 },
    { x: 190, y: 390, w: 120, h: 34 },
    { x: 650, y: 390, w: 120, h: 34 },
    { x: 420, y: 445, w: 120, h: 34 },
  ]
}

function circleRectCollision(circle, rect) {
  const nearestX = clamp(circle.x, rect.x, rect.x + rect.w)
  const nearestY = clamp(circle.y, rect.y, rect.y + rect.h)
  return Math.hypot(circle.x - nearestX, circle.y - nearestY) < circle.radius
}

function App() {
  const canvasRef = useRef(null)
  const gameRef = useRef(null)
  const keysRef = useRef({})
  const animationRef = useRef(null)
  const audioRef = useRef(null)
  const audioGraphRef = useRef(null)
  const mutedRef = useRef(false)
  const [status, setStatus] = useState('menu')
  const [difficulty, setDifficulty] = useState('normal')
  const [hud, setHud] = useState({ score: 0, wave: 1, lives: 3, enemies: 4, maxLives: 3 })
  const [muted, setMuted] = useState(false)

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      const AudioContext = window.AudioContext || window.webkitAudioContext
      if (!AudioContext) return null
      audioRef.current = new AudioContext()

      const context = audioRef.current
      const master = context.createGain()
      const compressor = context.createDynamicsCompressor()
      const dry = context.createGain()
      const wet = context.createGain()
      const reverb = context.createConvolver()
      const impulseLength = Math.floor(context.sampleRate * 0.85)
      const impulse = context.createBuffer(2, impulseLength, context.sampleRate)

      for (let channel = 0; channel < impulse.numberOfChannels; channel += 1) {
        const data = impulse.getChannelData(channel)
        for (let i = 0; i < impulseLength; i += 1) {
          const time = i / context.sampleRate
          const decay = Math.exp(-time * 5.8)
          const earlyReflection = i > context.sampleRate * 0.028 && i < context.sampleRate * 0.055
            ? 0.42 * Math.exp(-(i - context.sampleRate * 0.028) / (context.sampleRate * 0.008))
            : 0
          data[i] = (Math.random() * 2 - 1) * decay * 0.34 + earlyReflection * (Math.random() * 2 - 1)
        }
      }

      master.gain.value = 0.72
      compressor.threshold.value = -18
      compressor.knee.value = 14
      compressor.ratio.value = 5
      compressor.attack.value = 0.004
      compressor.release.value = 0.16
      dry.gain.value = 0.82
      wet.gain.value = 0.18
      reverb.buffer = impulse
      dry.connect(master)
      wet.connect(reverb)
      reverb.connect(master)
      master.connect(compressor)
      compressor.connect(context.destination)
      audioGraphRef.current = { dry, wet }
    }
    if (audioRef.current.state === 'suspended') audioRef.current.resume()
    return audioRef.current
  }, [])

  const playSound = useCallback((type) => {
    if (mutedRef.current) return
    const context = ensureAudio()
    if (!context) return
    const graph = audioGraphRef.current
    if (!graph) return

    const route = (node) => {
      node.connect(graph.dry)
      node.connect(graph.wet)
    }

    const tone = ({
      frequency,
      endFrequency,
      duration,
      volume,
      waveform = 'sine',
      delay = 0,
      pan = 0,
      filterFrequency = 0,
      attack = 0.006,
    }) => {
      const start = context.currentTime + delay
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const panner = context.createStereoPanner()
      const filter = filterFrequency ? context.createBiquadFilter() : null
      oscillator.type = waveform
      oscillator.frequency.setValueAtTime(frequency, start)
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), start + duration)
      gain.gain.setValueAtTime(0.001, start)
      gain.gain.exponentialRampToValueAtTime(volume, start + attack)
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration)
      panner.pan.setValueAtTime(pan, start)
      if (filter) {
        filter.type = 'lowpass'
        filter.frequency.setValueAtTime(filterFrequency, start)
        filter.Q.setValueAtTime(3, start)
        oscillator.connect(filter)
        filter.connect(gain)
      } else {
        oscillator.connect(gain)
      }
      gain.connect(panner)
      route(panner)
      oscillator.start(start)
      oscillator.stop(start + duration)
    }

    const noise = ({
      duration,
      volume,
      filterFrequency = 1000,
      filterType = 'lowpass',
      pan = 0,
      delay = 0,
      q = 1,
    }) => {
      const length = Math.floor(context.sampleRate * duration)
      const buffer = context.createBuffer(1, length, context.sampleRate)
      const channel = buffer.getChannelData(0)
      for (let i = 0; i < length; i += 1) {
        const envelope = 1 - i / length
        channel[i] = (Math.random() * 2 - 1) * envelope * envelope
      }
      const source = context.createBufferSource()
      const gain = context.createGain()
      const filter = context.createBiquadFilter()
      const panner = context.createStereoPanner()
      const start = context.currentTime + delay
      source.buffer = buffer
      filter.type = filterType
      filter.frequency.setValueAtTime(filterFrequency, start)
      filter.Q.setValueAtTime(q, start)
      gain.gain.setValueAtTime(0.001, start)
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.004)
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration)
      panner.pan.setValueAtTime(pan, start)
      source.connect(filter)
      filter.connect(gain)
      gain.connect(panner)
      route(panner)
      source.start(start)
      source.stop(start + duration)
    }

    if (type === 'player-shot') {
      noise({ duration: 0.075, volume: 0.13, filterFrequency: 1550, filterType: 'bandpass', q: 1.4, pan: 0.08 })
      noise({ duration: 0.19, volume: 0.085, filterFrequency: 560, q: 0.8, pan: 0.08 })
      tone({ frequency: 105, endFrequency: 24, duration: 0.26, volume: 0.14, waveform: 'sine', pan: 0.08 })
      tone({ frequency: 270, endFrequency: 55, duration: 0.1, volume: 0.045, waveform: 'square', pan: 0.08, filterFrequency: 1100 })
      tone({ frequency: 920, endFrequency: 210, duration: 0.045, volume: 0.018, waveform: 'triangle', pan: 0.08 })
    }
    if (type === 'enemy-shot') {
      noise({ duration: 0.085, volume: 0.065, filterFrequency: 1120, filterType: 'bandpass', q: 1.2, pan: -0.12 })
      noise({ duration: 0.16, volume: 0.045, filterFrequency: 410, q: 0.8, pan: -0.12 })
      tone({ frequency: 78, endFrequency: 21, duration: 0.22, volume: 0.09, waveform: 'sine', pan: -0.12 })
      tone({ frequency: 205, endFrequency: 48, duration: 0.1, volume: 0.032, waveform: 'square', pan: -0.12, filterFrequency: 720 })
    }
    if (type === 'hit') {
      noise({ duration: 0.065, volume: 0.07, filterFrequency: 2400, filterType: 'highpass', q: 2.4 })
      noise({ duration: 0.11, volume: 0.035, filterFrequency: 720, filterType: 'bandpass', q: 4 })
      tone({ frequency: 520, endFrequency: 105, duration: 0.13, volume: 0.055, waveform: 'triangle', filterFrequency: 1500 })
      tone({ frequency: 1550, endFrequency: 420, duration: 0.09, volume: 0.022, waveform: 'square', delay: 0.012 })
    }
    if (type === 'destroy') {
      noise({ duration: 0.42, volume: 0.16, filterFrequency: 620, q: 0.9 })
      noise({ duration: 0.16, volume: 0.08, filterFrequency: 2800, filterType: 'highpass', q: 2, delay: 0.025 })
      noise({ duration: 0.28, volume: 0.045, filterFrequency: 1550, filterType: 'bandpass', q: 5, delay: 0.06 })
      tone({ frequency: 88, endFrequency: 18, duration: 0.52, volume: 0.16, waveform: 'sawtooth', filterFrequency: 560 })
      tone({ frequency: 48, endFrequency: 16, duration: 0.62, volume: 0.12, waveform: 'sine' })
      tone({ frequency: 340, endFrequency: 72, duration: 0.19, volume: 0.035, waveform: 'square', delay: 0.055, filterFrequency: 1200 })
    }
    if (type === 'damage') {
      noise({ duration: 0.24, volume: 0.12, filterFrequency: 1150, filterType: 'bandpass', q: 3 })
      tone({ frequency: 155, endFrequency: 38, duration: 0.28, volume: 0.09, waveform: 'square', filterFrequency: 700 })
      tone({ frequency: 88, endFrequency: 25, duration: 0.36, volume: 0.07, waveform: 'sawtooth', delay: 0.03 })
    }
    if (type === 'wave') {
      tone({ frequency: 260, endFrequency: 330, duration: 0.14, volume: 0.035, waveform: 'sine' })
      tone({ frequency: 390, endFrequency: 495, duration: 0.16, volume: 0.035, waveform: 'sine', delay: 0.12 })
      tone({ frequency: 520, endFrequency: 660, duration: 0.18, volume: 0.032, waveform: 'sine', delay: 0.24 })
      tone({ frequency: 780, endFrequency: 920, duration: 0.24, volume: 0.026, waveform: 'triangle', delay: 0.36 })
    }
    if (type === 'gameover') {
      tone({ frequency: 220, endFrequency: 155, duration: 0.32, volume: 0.065, waveform: 'sawtooth', filterFrequency: 900 })
      tone({ frequency: 165, endFrequency: 92, duration: 0.38, volume: 0.055, waveform: 'square', delay: 0.28, filterFrequency: 700 })
      tone({ frequency: 110, endFrequency: 38, duration: 0.55, volume: 0.075, waveform: 'sawtooth', delay: 0.58, filterFrequency: 460 })
      noise({ duration: 0.42, volume: 0.045, filterFrequency: 620, delay: 0.58 })
    }
    if (type === 'start' || type === 'ui') {
      const isStart = type === 'start'
      tone({ frequency: isStart ? 240 : 420, endFrequency: isStart ? 380 : 520, duration: 0.11, volume: 0.035, waveform: 'sine' })
      tone({ frequency: isStart ? 380 : 620, endFrequency: isStart ? 620 : 760, duration: 0.13, volume: 0.03, waveform: 'triangle', delay: 0.09 })
      if (isStart) {
        tone({ frequency: 620, endFrequency: 920, duration: 0.16, volume: 0.025, waveform: 'sine', delay: 0.18 })
      }
    }
  }, [ensureAudio])

  const toggleSound = useCallback(() => {
    const nextMuted = !mutedRef.current
    mutedRef.current = nextMuted
    setMuted(nextMuted)
    if (!nextMuted) {
      ensureAudio()
      playSound('ui')
    }
  }, [ensureAudio, playSound])

  const resetGame = useCallback(() => {
    const settings = DIFFICULTY_SETTINGS[difficulty]
    const enemyCount = settings.startingEnemies
    keysRef.current = {}
    gameRef.current = {
      player: makePlayer(),
      enemies: Array.from({ length: enemyCount }, (_, index) => makeEnemy(index, 1, difficulty)),
      bullets: [],
      particles: [],
      obstacles: makeObstacles(),
      score: 0,
      wave: 1,
      lives: settings.playerLives,
      maxLives: settings.playerLives,
      difficulty,
      invulnerable: 120,
      shake: 0,
      time: 0,
      gameOverTriggered: false,
    }
    setHud({ score: 0, wave: 1, lives: settings.playerLives, enemies: enemyCount, maxLives: settings.playerLives })
  }, [difficulty])

  const startGame = useCallback(() => {
    resetGame()
    setStatus('playing')
    playSound('start')
  }, [playSound, resetGame])

  const spawnParticles = (game, x, y, color, count = 12) => {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4
      const speed = 1.5 + Math.random() * 3.5
      game.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 24 + Math.random() * 24,
        color,
        size: 2 + Math.random() * 4,
      })
    }
  }

  const fire = useCallback((source, friendly) => {
    const game = gameRef.current
    if (!game || source.cooldown > 0) return
    const settings = DIFFICULTY_SETTINGS[game.difficulty]
    const speed = friendly ? BULLET_SPEED : BULLET_SPEED * settings.enemyBulletSpeed
    game.bullets.push({
      x: source.x + Math.cos(source.angle) * 30,
      y: source.y + Math.sin(source.angle) * 30,
      vx: Math.cos(source.angle) * speed,
      vy: Math.sin(source.angle) * speed,
      radius: 5,
      friendly,
      life: 110,
    })
    source.cooldown = friendly ? 22 : (75 + Math.random() * 45) * settings.enemyFireDelay
    playSound(friendly ? 'player-shot' : 'enemy-shot')
  }, [playSound])

  useEffect(() => {
    const keyDown = (event) => {
      const controls = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D']
      if (controls.includes(event.key)) event.preventDefault()
      keysRef.current[event.key] = true
      if (event.key === 'Escape' && gameRef.current) {
        setStatus((current) => {
          if (current === 'playing') {
            keysRef.current = {}
            playSound('ui')
          } else if (current === 'paused') {
            playSound('ui')
          }
          return current === 'playing' ? 'paused' : current === 'paused' ? 'playing' : current
        })
      }
    }
    const keyUp = (event) => {
      keysRef.current[event.key] = false
    }
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    return () => {
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
    }
  }, [playSound])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')

    const drawTank = (tank, friendly) => {
      ctx.save()
      ctx.translate(tank.x, tank.y)
      ctx.rotate(tank.angle)
      ctx.shadowColor = friendly ? '#7df9ff' : '#ff5b66'
      ctx.shadowBlur = 14
      ctx.fillStyle = friendly ? '#20b8c4' : '#c8444f'
      ctx.strokeStyle = friendly ? '#8efaff' : '#ff9da3'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.roundRect(-20, -17, 40, 34, 8)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#142c33'
      ctx.fillRect(-16, -25, 10, 8)
      ctx.fillRect(6, -25, 10, 8)
      ctx.fillRect(-16, 17, 10, 8)
      ctx.fillRect(6, 17, 10, 8)
      ctx.fillStyle = friendly ? '#d1fdff' : '#ffd2d4'
      ctx.beginPath()
      ctx.arc(0, 0, 12, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#102229'
      ctx.fillRect(0, -4, 30, 8)
      ctx.restore()
    }

    const draw = (game) => {
      ctx.clearRect(0, 0, WIDTH, HEIGHT)
      const gradient = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 30, WIDTH / 2, HEIGHT / 2, 590)
      gradient.addColorStop(0, '#183b3d')
      gradient.addColorStop(1, '#08191d')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, WIDTH, HEIGHT)

      ctx.strokeStyle = 'rgba(91, 240, 229, .055)'
      ctx.lineWidth = 1
      for (let x = 0; x < WIDTH; x += 40) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, HEIGHT)
        ctx.stroke()
      }
      for (let y = 0; y < HEIGHT; y += 40) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(WIDTH, y)
        ctx.stroke()
      }

      game.obstacles.forEach((rect) => {
        ctx.fillStyle = '#29474a'
        ctx.strokeStyle = '#4d7375'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 6)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#35585a'
        ctx.fillRect(rect.x + 8, rect.y + 7, rect.w - 16, 5)
      })

      game.bullets.forEach((bullet) => {
        ctx.fillStyle = bullet.friendly ? '#aaffff' : '#ff8a91'
        ctx.shadowColor = ctx.fillStyle
        ctx.shadowBlur = 12
        ctx.beginPath()
        ctx.arc(bullet.x, bullet.y, bullet.radius, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
      })

      game.particles.forEach((particle) => {
        ctx.globalAlpha = clamp(particle.life / 40, 0, 1)
        ctx.fillStyle = particle.color
        ctx.beginPath()
        ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
        ctx.fill()
      })
      ctx.globalAlpha = 1

      if (game.invulnerable <= 0 || Math.floor(game.invulnerable / 8) % 2 === 0) {
        drawTank(game.player, true)
      }
      game.enemies.forEach((enemy) => drawTank(enemy, false))
    }

    const update = (game) => {
      game.time += 1
      game.invulnerable = Math.max(0, game.invulnerable - 1)
      game.shake = Math.max(0, game.shake - 1)
      const player = game.player
      const keys = keysRef.current
      const left = keys.ArrowLeft || keys.a || keys.A
      const right = keys.ArrowRight || keys.d || keys.D
      const up = keys.ArrowUp || keys.w || keys.W
      const down = keys.ArrowDown || keys.s || keys.S
      let dx = (right ? 1 : 0) - (left ? 1 : 0)
      let dy = (down ? 1 : 0) - (up ? 1 : 0)
      if (dx || dy) {
        const length = Math.hypot(dx, dy)
        dx = (dx / length) * PLAYER_SPEED
        dy = (dy / length) * PLAYER_SPEED
        player.angle = Math.atan2(dy, dx)
        const nextX = { ...player, x: player.x + dx }
        const nextY = { ...player, y: player.y + dy }
        if (!game.obstacles.some((rect) => circleRectCollision(nextX, rect))) {
          player.x = clamp(nextX.x, player.radius, WIDTH - player.radius)
        }
        if (!game.obstacles.some((rect) => circleRectCollision(nextY, rect))) {
          player.y = clamp(nextY.y, player.radius, HEIGHT - player.radius)
        }
      }
      player.cooldown = Math.max(0, player.cooldown - 1)
      if (keys[' '] && player.cooldown === 0) fire(player, true)

      game.enemies.forEach((enemy) => {
        enemy.cooldown = Math.max(0, enemy.cooldown - 1)
        enemy.flash = Math.max(0, enemy.flash - 1)
        const aim = Math.atan2(player.y - enemy.y, player.x - enemy.x)
        enemy.angle = aim
        const separation = distance(enemy, player) > 170
        if (separation) {
          const speed = enemy.speed
          const next = {
            ...enemy,
            x: enemy.x + Math.cos(aim) * speed,
            y: enemy.y + Math.sin(aim) * speed,
          }
          const blocked = game.obstacles.some((rect) => circleRectCollision(next, rect))
          if (!blocked) {
            enemy.x = clamp(next.x, enemy.radius, WIDTH - enemy.radius)
            enemy.y = clamp(next.y, enemy.radius, HEIGHT - enemy.radius)
          } else {
            enemy.angle += Math.PI / 2
          }
        }
        if (enemy.cooldown === 0 && distance(enemy, player) < 480) fire(enemy, false)
      })

      game.bullets.forEach((bullet) => {
        bullet.x += bullet.vx
        bullet.y += bullet.vy
        bullet.life -= 1
      })

      game.bullets.forEach((bullet) => {
        if (bullet.life <= 0) return
        if (bullet.x < 0 || bullet.x > WIDTH || bullet.y < 0 || bullet.y > HEIGHT) {
          bullet.life = 0
          return
        }
        if (game.obstacles.some((rect) =>
          bullet.x > rect.x && bullet.x < rect.x + rect.w &&
          bullet.y > rect.y && bullet.y < rect.y + rect.h)) {
          bullet.life = 0
          spawnParticles(game, bullet.x, bullet.y, '#d8b875', 5)
          return
        }
        if (bullet.friendly) {
          game.enemies.forEach((enemy) => {
            if (bullet.life > 0 && distance(bullet, enemy) < enemy.radius + bullet.radius) {
              bullet.life = 0
              enemy.health -= 1
              enemy.flash = 8
              spawnParticles(game, bullet.x, bullet.y, '#ff6b73', 10)
              playSound('hit')
              if (enemy.health <= 0) {
                game.score += 100
                game.shake = 8
                spawnParticles(game, enemy.x, enemy.y, '#ffb347', 20)
                playSound('destroy')
              }
            }
          })
        } else if (game.invulnerable <= 0 && distance(bullet, player) < player.radius + bullet.radius) {
          bullet.life = 0
          game.lives -= 1
          game.invulnerable = 120
          game.shake = 12
          spawnParticles(game, player.x, player.y, '#7df9ff', 18)
          playSound('damage')
          if (game.lives <= 0 && !game.gameOverTriggered) {
            game.gameOverTriggered = true
            playSound('gameover')
            setStatus('gameover')
          }
        }
      })

      game.enemies = game.enemies.filter((enemy) => enemy.health > 0)
      game.bullets = game.bullets.filter((bullet) => bullet.life > 0)
      game.particles.forEach((particle) => {
        particle.x += particle.vx
        particle.y += particle.vy
        particle.vx *= 0.97
        particle.vy *= 0.97
        particle.life -= 1
      })
      game.particles = game.particles.filter((particle) => particle.life > 0)

      if (game.enemies.length === 0) {
        game.wave += 1
        game.score += 250
        const settings = DIFFICULTY_SETTINGS[game.difficulty]
        const count = Math.min(settings.startingEnemies + game.wave - 1, settings.maxEnemies)
        game.enemies = Array.from({ length: count }, (_, index) => makeEnemy(index, game.wave, game.difficulty))
        game.player.x = WIDTH / 2
        game.player.y = HEIGHT - 70
        game.invulnerable = 90
        playSound('wave')
      }

      setHud({
        score: game.score,
        wave: game.wave,
        lives: game.lives,
        enemies: game.enemies.length,
        maxLives: game.maxLives,
      })
    }

    const loop = () => {
      const game = gameRef.current
      if (game && status === 'playing') update(game)
      if (game) {
        ctx.save()
        if (game.shake > 0) {
          ctx.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake)
        }
        draw(game)
        ctx.restore()
      } else {
        ctx.clearRect(0, 0, WIDTH, HEIGHT)
        const gradient = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, 30, WIDTH / 2, HEIGHT / 2, 590)
        gradient.addColorStop(0, '#183b3d')
        gradient.addColorStop(1, '#08191d')
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, WIDTH, HEIGHT)
      }
      animationRef.current = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(animationRef.current)
  }, [fire, playSound, status])

  const pressControl = (key, active) => {
    keysRef.current[key] = active
  }

  const beginTouchControl = (event, key) => {
    event.preventDefault()
    pressControl(key, true)
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      event.currentTarget.setPointerCapture(event.pointerId)
    }
  }

  const endTouchControl = (event, key) => {
    event.preventDefault()
    pressControl(key, false)
  }

  const beginNativeTouchControl = (event, key) => {
    pressControl(key, true)
  }

  const endNativeTouchControl = (event, key) => {
    pressControl(key, false)
  }

  const pauseGame = () => {
    keysRef.current = {}
    setStatus('paused')
  }

  return (
    <main className="game-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">T</span>
          <div>
            <strong>TANK FRONTIER</strong>
            <small>ARMORED COMBAT</small>
          </div>
        </div>
        <div className="status-pill"><span /> SYSTEM ONLINE</div>
        <button
          type="button"
          className="sound-toggle"
          aria-label={muted ? 'Enable game sounds' : 'Mute game sounds'}
          aria-pressed={!muted}
          onClick={toggleSound}
        >
          {muted ? 'SOUND OFF' : 'SOUND ON'}
        </button>
      </header>

      <section className="game-layout">
        <aside className="panel stats-panel">
          <p className="eyebrow">MISSION DATA</p>
          <div className="stat"><span>SCORE</span><strong>{hud.score.toString().padStart(6, '0')}</strong></div>
          <div className="stat"><span>WAVE</span><strong>{hud.wave.toString().padStart(2, '0')}</strong></div>
          <div className="stat"><span>ENEMY UNITS</span><strong>{hud.enemies}</strong></div>
          <div className="divider" />
          <p className="eyebrow">ARMOR</p>
          <div className="lives">{Array.from({ length: hud.maxLives }, (_, i) => <i key={i} className={i < hud.lives ? 'active' : ''}>◆</i>)}</div>
          <p className="hint">Clear every enemy unit to advance to the next wave.</p>
        </aside>

        <div className={`arena-wrap ${status === 'menu' || status === 'gameover' || status === 'paused' ? 'compact-arena' : ''}`}>
          <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} aria-label="Tank Frontier game arena" />
          {status === 'menu' && (
            <div className="overlay">
              <div className="overlay-card">
                <p className="eyebrow">TACTICAL SIMULATION</p>
                <h1>ENTER THE<br /><em>FRONTIER</em></h1>
                <p>Outmaneuver enemy armor. Survive escalating waves. Own the battlefield.</p>
                <p className="difficulty-label">SELECT LEVEL</p>
                <div className="difficulty-select" aria-label="Difficulty level">
                  {Object.entries(DIFFICULTY_SETTINGS).map(([key, settings]) => (
                    <button
                      type="button"
                      key={key}
                      className={difficulty === key ? 'selected' : ''}
                      aria-pressed={difficulty === key}
                      onClick={() => setDifficulty(key)}
                    >
                      {settings.label}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={startGame}>DEPLOY TANK <span>→</span></button>
              </div>
            </div>
          )}
          {status === 'paused' && (
            <div className="overlay compact">
              <div className="overlay-card">
                <p className="eyebrow">SIMULATION HALTED</p>
                <h2>PAUSED</h2>
                <button type="button" onClick={() => setStatus('playing')}>RESUME <span>→</span></button>
              </div>
            </div>
          )}
          {status === 'gameover' && (
            <div className="overlay compact">
              <div className="overlay-card">
                <p className="eyebrow">UNIT DESTROYED</p>
                <h2>MISSION FAILED</h2>
                <p>Final score <strong>{hud.score}</strong></p>
                <button type="button" onClick={startGame}>REDEPLOY <span>↻</span></button>
              </div>
            </div>
          )}
        </div>

        {status === 'playing' && (
          <div className="touch-controls">
            <div className="dpad">
              <button type="button" aria-label="Move up" onPointerDown={(event) => beginTouchControl(event, 'w')} onPointerUp={(event) => endTouchControl(event, 'w')} onPointerCancel={(event) => endTouchControl(event, 'w')} onLostPointerCapture={(event) => endTouchControl(event, 'w')} onTouchStart={(event) => beginNativeTouchControl(event, 'w')} onTouchEnd={(event) => endNativeTouchControl(event, 'w')} onTouchCancel={(event) => endNativeTouchControl(event, 'w')} onContextMenu={(event) => event.preventDefault()}>▲</button>
              <button type="button" aria-label="Move left" onPointerDown={(event) => beginTouchControl(event, 'a')} onPointerUp={(event) => endTouchControl(event, 'a')} onPointerCancel={(event) => endTouchControl(event, 'a')} onLostPointerCapture={(event) => endTouchControl(event, 'a')} onTouchStart={(event) => beginNativeTouchControl(event, 'a')} onTouchEnd={(event) => endNativeTouchControl(event, 'a')} onTouchCancel={(event) => endNativeTouchControl(event, 'a')} onContextMenu={(event) => event.preventDefault()}>◀</button>
              <button type="button" aria-label="Move down" onPointerDown={(event) => beginTouchControl(event, 's')} onPointerUp={(event) => endTouchControl(event, 's')} onPointerCancel={(event) => endTouchControl(event, 's')} onLostPointerCapture={(event) => endTouchControl(event, 's')} onTouchStart={(event) => beginNativeTouchControl(event, 's')} onTouchEnd={(event) => endNativeTouchControl(event, 's')} onTouchCancel={(event) => endNativeTouchControl(event, 's')} onContextMenu={(event) => event.preventDefault()}>▼</button>
              <button type="button" aria-label="Move right" onPointerDown={(event) => beginTouchControl(event, 'd')} onPointerUp={(event) => endTouchControl(event, 'd')} onPointerCancel={(event) => endTouchControl(event, 'd')} onLostPointerCapture={(event) => endTouchControl(event, 'd')} onTouchStart={(event) => beginNativeTouchControl(event, 'd')} onTouchEnd={(event) => endNativeTouchControl(event, 'd')} onTouchCancel={(event) => endNativeTouchControl(event, 'd')} onContextMenu={(event) => event.preventDefault()}>▶</button>
            </div>
            <div className="mobile-actions">
              <button type="button" className="fire-button" aria-label="Fire" onPointerDown={(event) => beginTouchControl(event, ' ')} onPointerUp={(event) => endTouchControl(event, ' ')} onPointerCancel={(event) => endTouchControl(event, ' ')} onLostPointerCapture={(event) => endTouchControl(event, ' ')} onTouchStart={(event) => beginNativeTouchControl(event, ' ')} onTouchEnd={(event) => endNativeTouchControl(event, ' ')} onTouchCancel={(event) => endNativeTouchControl(event, ' ')} onContextMenu={(event) => event.preventDefault()}>FIRE</button>
              <button type="button" className="pause-button" aria-label="Pause game" onClick={pauseGame}>Ⅱ</button>
            </div>
          </div>
        )}

        <aside className="panel controls-panel">
          <p className="eyebrow">CONTROLS</p>
          <div className="control-row"><span>MOVE</span><div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></div></div>
          <div className="control-row"><span>OR</span><div><kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd></div></div>
          <div className="control-row"><span>FIRE</span><kbd className="wide">SPACE</kbd></div>
          <div className="control-row"><span>PAUSE</span><kbd>ESC</kbd></div>
          <div className="divider" />
          <p className="objective"><b>OBJECTIVE</b><br />Destroy all enemy tanks while keeping your armor intact.</p>
        </aside>
      </section>

      <footer>
        <span>NEON DIVISION // BUILD 01.26</span>
        <span>WASD / ARROWS TO MOVE · SPACE TO FIRE</span>
      </footer>
    </main>
  )
}

export default App
