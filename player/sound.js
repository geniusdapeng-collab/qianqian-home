// 本地演示配乐。每段由一个低音和四个旋律音位组成，0 为休止。
const sound = (() => {
  const phrases = [
    [
      [48, 64, 67, 72, 74],
      [45, 72, 69, 64, 67],
      [41, 65, 69, 72, 76],
      [48, 74, 67, 64, 72],
    ],
    [
      [38, 57, 62, 0, 65],
      [34, 62, 65, 0, 69],
      [41, 60, 67, 0, 69],
      [38, 65, 64, 0, 62],
    ],
    [
      [41, 60, 64, 69, 0],
      [43, 59, 62, 67, 69],
      [40, 59, 64, 67, 0],
      [45, 64, 60, 59, 57],
    ],
    [
      [43, 59, 62, 67, 69],
      [47, 66, 62, 71, 0],
      [48, 64, 67, 71, 74],
      [43, 71, 69, 62, 67],
    ],
    [
      [46, 65, 70, 74, 77],
      [43, 67, 70, 74, 70],
      [39, 63, 70, 72, 75],
      [46, 77, 74, 72, 70],
    ],
    [
      [45, 64, 60, 0, 57],
      [41, 60, 57, 0, 53],
      [48, 64, 62, 0, 60],
      [45, 60, 0, 57, 0],
    ],
    [
      [38, 57, 62, 66, 0],
      [43, 59, 62, 67, 69],
      [45, 64, 69, 73, 76],
      [38, 69, 66, 74, 0],
    ],
    [
      [48, 67, 64, 62, 0],
      [45, 64, 60, 57, 0],
      [41, 60, 57, 53, 0],
      [48, 55, 0, 60, 0],
    ],
  ];
  let ctx,
    active,
    enabled = false;

  function release() {
    if (!active) return;
    const { bus, voices } = active;
    const now = ctx.currentTime;
    bus.gain.setTargetAtTime(0, now, 0.014);
    voices.forEach((osc) => osc.stop(now + 0.09));
    setTimeout(() => bus.disconnect(), 120);
    active = null;
  }

  function close(target) {
    if (target && target.state !== 'closed') {
      target.close().catch((error) => console.warn('配乐资源释放失败', error));
    }
  }

  return {
    async enable() {
      const target = (ctx ||= new AudioContext());
      try {
        await target.resume();
        if (ctx === target) enabled = true;
      } catch (error) {
        if (ctx === target) this.disable();
        throw error;
      }
    },
    disable() {
      release();
      enabled = false;
      const old = ctx;
      ctx = null;
      if (old) setTimeout(() => close(old), 130);
    },
    stop: release,
    sync(scene, step, playing, narration) {
      const notes = phrases[scene]?.[step % 4];
      if (!enabled || !playing || !Array.isArray(notes)) return release();
      if (active?.notes === notes) return;
      release();
      const bus = ctx.createGain(),
        voices = [];
      active = { bus, voices, notes };
      bus.gain.value = narration ? 0.16 : 0.4;
      bus.connect(ctx.destination);
      const start = ctx.currentTime + 0.02;
      const beat = [0.53, 0.69, 0.55, 0.49, 0.39, 0.75, 0.5, 0.66][scene];
      for (let bar = 0; bar < 5; bar++) {
        const chord = phrases[scene][(step + bar) % 4];
        chord.forEach((midi, i) => {
          if (!midi) return;
          const t = start + bar * 4 * beat + (i ? 0.09 + (i - 1) * beat : 0);
          if (t - start > 11) return;
          // 基音、略微失谐的弦音、短促的二次谐波。
          for (const [ratio, level, attack, decay] of [
            [1, 0.095, 0.025, 2.0],
            [1.002, 0.035, 0.14, 2.4],
            [2.004, 0.019, 0.012, 0.8],
          ]) {
            const osc = ctx.createOscillator(),
              env = ctx.createGain();
            osc.frequency.value = 440 * 2 ** ((midi - 69) / 12) * ratio;
            const end = t + decay + (i ? 0 : 1.3);
            env.gain.setValueAtTime(0, t);
            env.gain.linearRampToValueAtTime(level, t + attack);
            env.gain.exponentialRampToValueAtTime(0.00005, end);
            osc.connect(env).connect(bus);
            osc.start(t);
            osc.stop(end);
            voices.push(osc);
          }
        });
      }
    },
  };
})();
