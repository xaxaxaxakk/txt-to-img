import {forEachHighlightRun, parseHighlights} from "./highlight-text.js";

const QUOTE_PAIRS = {'"': '"', "“": "”", "「": "」", "『": "』"};

function parseMarkdownSpans(sourceText, base) {
    const spans = [];
    let currentText = "";
    let bold = false;
    let italic = false;
    let strikethrough = false;
    let underline = false;
    let i = 0;
    const flush = () => {
        if (currentText) spans.push({text: currentText, bold, italic, strikethrough, underline, fontColor: null, bgColor: null, fontFamily: null, start: base + i - currentText.length});
        currentText = "";
    };

    while (i < sourceText.length) {
        const openChar = sourceText[i];
        const closeChar = QUOTE_PAIRS[openChar];
        const closeIndex = closeChar ? sourceText.indexOf(closeChar, i + 1) : -1;
        if (closeIndex !== -1) {
            flush();
            const quoteMark = {bold, italic, strikethrough, underline, fontColor: null, bgColor: null, fontFamily: null, quote: true};
            spans.push({...quoteMark, text: openChar, start: base + i});
            parseMarkdownSpans(sourceText.slice(i + 1, closeIndex), base + i + 1).forEach((innerSpan) => spans.push({...innerSpan, quote: true}));
            spans.push({...quoteMark, text: closeChar, start: base + closeIndex});
            i = closeIndex + 1;
            continue;
        }
        if (sourceText.slice(i, i + 3) === "***") {
            flush();
            bold = !bold;
            italic = !italic;
            i += 3;
        } else if (sourceText.slice(i, i + 2) === "**") {
            flush();
            bold = !bold;
            i += 2;
        } else if (sourceText.slice(i, i + 2) === "__") {
            flush();
            underline = !underline;
            i += 2;
        } else if (sourceText.slice(i, i + 2) === "~~") {
            flush();
            strikethrough = !strikethrough;
            i += 2;
        } else if (openChar === "*") {
            flush();
            italic = !italic;
            i++;
        } else {
            currentText += openChar;
            i++;
        }
    }

    flush();
    return spans;
}

function applyHighlightMarks(spans, marks) {
    return spans.flatMap((span) => {
        const parts = [];
        forEachHighlightRun(span.text, marks.slice(span.start, span.start + span.text.length), (text, mark, from) => {
            const part = {...span, text, start: span.start + from, joined: from > 0};
            if (mark && !mark.missing) {
                part.fontColor = mark.useTagFontColor ? mark.fontColor : null;
                part.bgColor = mark.useTagBgColor ? mark.bgColor : null;
                part.fontFamily = mark.fontFamily || null;
                part.htmlFontFamily = mark.htmlFontFamily || null;
                part.fontSize = mark.useTagFontSize ? mark.fontSize || null : null;
                part.strokeWidth = mark.strokeWidth || null;
            }
            parts.push(part);
        });
        return parts;
    });
}

export function enableMarkdown(text, options = {}) {
    const {allowHeading = true, isHtmlMode = false, setHighlighterTags = [], globalFontSize = 38, offset = 0} = options;
    const {plain, marks} = options.marks ? {plain: text, marks: options.marks} : parseHighlights(text, setHighlighterTags);
    let headingSizeBonus = 0;
    let sourceText = plain;

    if (allowHeading) {
        const headingMatch = plain.match(/^\s*(#{1,3})\s+(.+)$/);
        if (headingMatch) {
            const hashCount = headingMatch[1].length;
            const baseHeadingBonus = (4 - hashCount) * 2;
            headingSizeBonus = isHtmlMode ? baseHeadingBonus : baseHeadingBonus + 1;
            sourceText = headingMatch[2];
        }
    }

    return applyHighlightMarks(parseMarkdownSpans(sourceText, plain.length - sourceText.length), marks).map((span) => ({
        ...span,
        start: span.start + offset,
        ...(headingSizeBonus > 0 ? {fontSize: (parseInt(span.fontSize, 10) || globalFontSize) + headingSizeBonus} : {}),
    }));
}

export function escapeHTML(text = "") {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function escapeCSSURL(url = "") {
    return String(url).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function toRGBA(hex, alpha = 1) {
    const fallback = `rgba(255,255,255,${alpha})`;
    if (!hex || typeof hex !== "string") return fallback;

    const cleanHex = hex.replace("#", "").trim();
    if (![3, 6].includes(cleanHex.length)) return fallback;

    const fullHex =
        cleanHex.length === 3 ?
            cleanHex
                .split("")
                .map((ch) => ch + ch)
                .join("")
        :   cleanHex;

    const r = parseInt(fullHex.slice(0, 2), 16);
    const g = parseInt(fullHex.slice(2, 4), 16);
    const b = parseInt(fullHex.slice(4, 6), 16);

    if ([r, g, b].some(Number.isNaN)) return fallback;
    return `rgba(${r},${g},${b},${alpha})`;
}

export function normalizeHexColor(color = "#000000") {
    const normalized = String(color || "")
        .trim()
        .toLowerCase();
    if (!normalized) return null;
    let hex = normalized.startsWith("#") ? normalized.slice(1) : normalized;
    if (hex.length === 3) {
        hex = hex
            .split("")
            .map((ch) => ch + ch)
            .join("");
    }
    if (!/^[0-9a-f]{6}$/.test(hex)) return null;
    return `#${hex}`;
}

export function mixHexColors(colorA, colorB, ratio = 0.5) {
    const a = normalizeHexColor(colorA);
    const b = normalizeHexColor(colorB);
    if (!a || !b) return a || b || "#000000";

    const clampRatio = Math.max(0, Math.min(1, Number(ratio)));
    const ar = parseInt(a.slice(1, 3), 16);
    const ag = parseInt(a.slice(3, 5), 16);
    const ab = parseInt(a.slice(5, 7), 16);
    const br = parseInt(b.slice(1, 3), 16);
    const bg = parseInt(b.slice(3, 5), 16);
    const bb = parseInt(b.slice(5, 7), 16);

    const r = Math.round(ar + (br - ar) * clampRatio);
    const g = Math.round(ag + (bg - ag) * clampRatio);
    const bl = Math.round(ab + (bb - ab) * clampRatio);
    const toHex = (n) => n.toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(bl)}`;
}

export function buildSmoothGradientCSS(colorA, colorB, angle = "135deg") {
    const c1 = normalizeHexColor(colorA) || colorA;
    const c2 = normalizeHexColor(colorB) || colorB;
    const c25 = mixHexColors(c1, c2, 0.25);
    const c50 = mixHexColors(c1, c2, 0.5);
    const c75 = mixHexColors(c1, c2, 0.75);
    return `linear-gradient(${angle}, ${c1} 0%, ${c25} 35%, ${c50} 60%, ${c75} 80%, ${c2} 100%)`;
}

export function addSmoothGradientStops(gradient, colorA, colorB) {
    const c1 = normalizeHexColor(colorA) || colorA;
    const c2 = normalizeHexColor(colorB) || colorB;
    gradient.addColorStop(0, c1);
    gradient.addColorStop(0.35, mixHexColors(c1, c2, 0.25));
    gradient.addColorStop(0.6, mixHexColors(c1, c2, 0.5));
    gradient.addColorStop(0.8, mixHexColors(c1, c2, 0.75));
    gradient.addColorStop(1, c2);
}
