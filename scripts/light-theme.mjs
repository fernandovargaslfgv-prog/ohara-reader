// Build step: derives the light theme from the approved dark stylesheets, so the two never drift apart.
// Neutral colours are flipped in lightness; accent colours stay. Dark rules are left untouched.
const COLOR = /#[0-9a-f]{3,8}\b|rgba?\([^()]*\)|\b(?:white|black)\b(?!-)/gi;
const SCOPE = ':where(html[data-theme=light])';

function parse(token) {
  const t = token.toLowerCase();
  if (t === 'white') return [255, 255, 255, 1];
  if (t === 'black') return [0, 0, 0, 1];
  if (t[0] === '#') {
    let h = t.slice(1);
    if (h.length < 6) h = [...h].map(c => c + c).join('');
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1);
  }
  const parts = t.slice(t.indexOf('(') + 1, -1).split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.some(p => !/^[\d.]+%?$/.test(p))) return null;
  const channel = p => p.endsWith('%') ? parseFloat(p) * 2.55 : Number(p);
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : Number(parts[3]);
  return [channel(parts[0]), channel(parts[1]), channel(parts[2]), alpha];
}
const isAccent = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) > 45;

export function toLight(token) {
  const color = parse(token);
  if (!color || isAccent(color)) return token;
  const [r, g, b, a] = color;
  const lightness = (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
  // Near black becomes near white, white becomes near black; the tint is preserved.
  const shift = (0.97 - lightness * 0.89 - lightness) * 255;
  const [x, y, z] = [r, g, b].map(v => Math.round(Math.min(255, Math.max(0, v + shift))));
  return a === 1 ? `rgb(${x} ${y} ${z})` : `rgb(${x} ${y} ${z} / ${+a.toFixed(3)})`;
}

function accentBackground(rule) {
  return rule.nodes.some(node => node.type === 'decl' && /^background(-color|-image)?$/.test(node.prop) &&
    (/var\(--(a-|color-red|accent|red|or-red|ohara-red)/.test(node.value) || (node.value.match(COLOR) || []).some(t => { const c = parse(t); return c && isAccent(c) && c[3] > 0.5; })));
}

// A solid accent surface that relies on inherited text needs white text once the page text turns dark.
const solidAccent = node => node.type === 'decl' && /^background(-color|-image)?$/.test(node.prop) &&
  !/transparent|color-mix/.test(node.value) && /var\(--a-[0-9a-f]{6}/.test(node.value);

function scope(selector) {
  if (/^(html|:root)/.test(selector)) return selector.replace(/^(html|:root)/, '$1:where([data-theme=light])');
  return `${SCOPE} ${selector}`;
}

export default function lightTheme() {
  return {
    postcssPlugin: 'ohara-light-theme',
    OnceExit(root) {
      const file = root.source?.input?.file || '';
      if (/light\.css|fontsource/.test(file)) return;
      const rules = [];
      root.walkRules(rule => {
        if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
        if (!/data-theme/.test(rule.selector)) rules.push(rule);
      });
      for (const rule of rules) {
        const keepText = accentBackground(rule);
        const changed = [];
        for (const node of rule.nodes) {
          if (node.type !== 'decl' || /shadow|^mask|^-webkit-mask/.test(node.prop) || (keepText && node.prop === 'color')) continue;
          const value = node.value.replace(COLOR, toLight);
          if (value !== node.value) changed.push(node.clone({ value }));
        }
        if (rule.nodes.some(solidAccent) && !rule.nodes.some(node => node.prop === 'color')) changed.push(rule.nodes.find(solidAccent).clone({ prop: 'color', value: '#fff' }));
        if (!changed.length) continue;
        const clone = rule.clone({ selectors: rule.selectors.map(scope) });
        clone.removeAll();
        clone.append(changed);
        rule.after(clone);
      }
    },
  };
}
lightTheme.postcss = true;
