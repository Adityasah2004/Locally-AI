// The mascot looks at the pointer and blinks when pressed.
(() => {
  const face = document.getElementById("face"), eyes = document.getElementById("eyes");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const blink = () => { face.classList.remove("blink"); void face.offsetWidth; face.classList.add("blink"); };
  face.addEventListener("click", blink);
  face.addEventListener("animationend", () => face.classList.remove("blink"));
  addEventListener("pointermove", (e) => {
    if (still.matches || scrollY > innerHeight) return;
    const r = face.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height * .43), far = Math.hypot(dx, dy) || 1, pull = Math.min(1, far / (r.width / 2));
    eyes.style.transform = `translate(${(dx / far * 9 * pull).toFixed(2)}px, ${(dy / far * 7 * pull).toFixed(2)}px)`;
  }, { passive: true });
  setTimeout(blink, 900);
})();
