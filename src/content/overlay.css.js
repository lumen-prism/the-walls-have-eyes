// The overlay's styles, as a string injected into the shadow root. Palette and type
// follow .kiro/steering/design.md. Only transform, opacity and lid-path updates animate.

export const FONT_SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
export const FONT_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export const OVERLAY_CSS = `
:host { all: initial; }

.root {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  pointer-events: none;
  opacity: 0;
  transition: opacity 900ms ease-out;
  font: 13px/1.4 ${FONT_SERIF};
  color: #d9d2c3;
  -webkit-font-smoothing: antialiased;
}
.root.visible { opacity: 1; }
.root.reduced { transition-duration: 200ms; }

.dim {
  position: absolute;
  inset: 0;
  backdrop-filter: saturate(0.6) brightness(0.55);
  -webkit-backdrop-filter: saturate(0.6) brightness(0.55);
}
.vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at center, rgba(7, 6, 10, 0) 45%, rgba(7, 6, 10, 0.7) 100%);
}
.deepen {
  position: absolute;
  inset: 0;
  background: #07060a;
  opacity: 0;
  transition: opacity 1500ms ease-out;
}
.root.deeper .deepen { opacity: 0.35; }
.root.reduced .deepen { transition-duration: 150ms; }
.grain {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0.07;
}

.eyes { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }

.empty {
  position: absolute;
  left: 50%;
  top: 42%;
  transform: translate(-50%, -50%);
  max-width: min(32em, calc(100vw - 32px));
  text-align: center;
  font-size: 18px;
  font-style: italic;
  color: #d9d2c3;
  opacity: 0.85;
}

.bar {
  position: absolute;
  left: 50%;
  bottom: 8px;
  transform: translateX(-50%);
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100vw - 16px);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 14px;
  padding: 8px 14px;
  background: rgba(14, 12, 20, 0.85);
  border-top: 1px solid rgba(217, 210, 195, 0.25);
  color: #d9d2c3;
  font-size: 13px;
  pointer-events: auto;
}
.counter {
  font-variant: small-caps;
  letter-spacing: 0.12em;
}
.bar button {
  appearance: none;
  background: none;
  border: 0;
  border-bottom: 1px solid rgba(217, 210, 195, 0.25);
  border-radius: 0;
  padding: 2px 0;
  margin: 0;
  color: #d9d2c3;
  font: inherit;
  cursor: pointer;
}
.bar button:hover { border-bottom-color: #d9d2c3; }
.bar button:focus-visible { outline: 2px solid #d9d2c3; outline-offset: 3px; }
.bar button[disabled] { color: #8b8577; cursor: default; border-bottom-color: transparent; }
.note { color: #8b8577; font-style: italic; }

.eye { cursor: pointer; outline: none; }
.eye * { pointer-events: none; }
.eye .hit { pointer-events: all; }
.eye .ring { opacity: 0; }
.eye:focus-visible .ring { opacity: 1; }
`;
