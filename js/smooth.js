/* Akston: inertial smooth scrolling for mouse wheel and trackpad.
   Touch screens keep native scrolling; off when the visitor prefers reduced motion. */
(function () {
  var mq = window.matchMedia;
  if (!window.Lenis || !mq || mq('(prefers-reduced-motion: reduce)').matches || !mq('(hover: hover) and (pointer: fine)').matches) return;
  var css = document.createElement('style');
  css.textContent = 'html.lenis,html.lenis body{height:auto}html.lenis.lenis-smooth{scroll-behavior:auto!important}.lenis.lenis-stopped{overflow:clip}.lenis.lenis-smooth iframe{pointer-events:none}';
  document.head.appendChild(css);
  window.akstonScroll = new Lenis({ autoRaf: true, lerp: 0.1, wheelMultiplier: 1, smoothWheel: true, anchors: true });
})();
