"use strict";

// Shared by the side panel and the Question Bank content script.
const launchConfetti = (() => {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;width:100%;height:100%;pointer-events:none";
  const context = canvas.getContext("2d");
  const colors = [
    "#2563eb",
    "#3b82f6",
    "#60a5fa",
    "#10b981",
    "#f59e0b",
    "#ec4899",
    "#8b5cf6"
  ];
  const frameDuration = 1000 / 60;
  let particles = [];
  let previousTime = null;

  function resizeCanvas() {
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.floor(window.innerWidth * scale);
    canvas.height = Math.floor(window.innerHeight * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
  }

  function createParticle(x, y) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.65;
    const speed = 2.4 + Math.random() * 4.4;
    const isCircle = Math.random() > 0.65;
    return {
      x: x + (Math.random() - 0.5) * 6,
      y: y - 12 + (Math.random() - 0.5) * 4,
      velocityX: Math.cos(angle) * speed,
      velocityY: Math.sin(angle) * speed - 0.8,
      gravity: 0.14 + Math.random() * 0.06,
      width: isCircle ? 5 : 5 + Math.random() * 4,
      height: isCircle ? 5 : 3 + Math.random() * 3,
      isCircle,
      color: colors[Math.floor(Math.random() * colors.length)],
      rotation: Math.random() * Math.PI * 2,
      rotationSpeed: (Math.random() - 0.5) * 0.28,
      life: 0,
      maxLife: 46 + Math.floor(Math.random() * 24)
    };
  }

  function drawParticle(particle) {
    const progress = particle.life / particle.maxLife;
    context.save();
    context.globalAlpha =
      progress < 0.45 ? 1 : Math.max(0, 1 - (progress - 0.45) / 0.55);
    context.translate(particle.x, particle.y);
    context.rotate(particle.rotation);
    context.fillStyle = particle.color;
    if (particle.isCircle) {
      context.beginPath();
      context.arc(0, 0, particle.width / 2, 0, Math.PI * 2);
      context.fill();
    } else {
      context.fillRect(
        -particle.width / 2,
        -particle.height / 2,
        particle.width,
        particle.height
      );
    }
    context.restore();
  }

  function animate(time) {
    // Scale by elapsed time so the speed is the same on every display.
    const step =
      previousTime === null
        ? 1
        : Math.min(3, (time - previousTime) / frameDuration);
    previousTime = time;
    context.clearRect(0, 0, window.innerWidth, window.innerHeight);

    particles.forEach((particle) => {
      const drag = 0.965 ** step;
      particle.life += step;
      particle.velocityX *= drag;
      particle.velocityY = particle.velocityY * drag + particle.gravity * step;
      particle.x += particle.velocityX * step;
      particle.y += particle.velocityY * step;
      particle.rotation += particle.rotationSpeed * step;
    });
    particles = particles.filter((particle) => particle.life < particle.maxLife);
    particles.forEach(drawParticle);

    if (particles.length > 0) {
      window.requestAnimationFrame(animate);
    } else {
      previousTime = null;
      canvas.remove();
    }
  }

  window.addEventListener("resize", resizeCanvas);

  return (x, y) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const isIdle = particles.length === 0;
    particles.push(...Array.from({ length: 34 }, () => createParticle(x, y)));
    if (isIdle) {
      resizeCanvas();
      // Outside the body, so page observers do not react to the animation.
      document.documentElement.appendChild(canvas);
      window.requestAnimationFrame(animate);
    }
  };
})();
