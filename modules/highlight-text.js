import {escapeRegExp} from "./replace-words.js";

const AUTO_TAG_SOURCE = "hl\\d+";

export function parseHighlights(text, tags = []) {
    const source = String(text ?? "");
    const tagMap = new Map();
    (tags || []).forEach((tag) => {
        if (tag?.name) tagMap.set(String(tag.name).toLowerCase(), tag);
    });
    const names = [...Array.from(tagMap.keys(), escapeRegExp).sort((a, b) => b.length - a.length), AUTO_TAG_SOURCE].join("|");
    const tokens = [];
    const open = [];
    for (const match of source.matchAll(new RegExp(`<(/?)(${names})>`, "gi"))) {
        const token = {index: match.index, length: match[0].length, close: !!match[1], name: match[2].toLowerCase(), paired: false};
        tokens.push(token);
        if (!token.close) {
            open.push(token);
            continue;
        }
        let at = open.length - 1;
        while (at >= 0 && open[at].name !== token.name) at--;
        if (at < 0) continue;
        open[at].paired = true;
        token.paired = true;
        open.length = at;
    }

    let plain = "";
    let cursor = 0;
    const marks = [];
    const active = [];
    const take = (end) => {
        const mark = active[active.length - 1] || null;
        for (let i = cursor; i < end; i++) marks.push(mark);
        plain += source.slice(cursor, end);
    };
    tokens
        .filter((token) => token.paired)
        .forEach((token) => {
            take(token.index);
            cursor = token.index + token.length;
            if (token.close) active.pop();
            else active.push(tagMap.get(token.name) || {name: token.name, missing: true});
        });
    take(source.length);
    return {plain, marks};
}

export function forEachHighlightRun(plain, marks, callback) {
    let start = 0;
    while (start < plain.length) {
        const mark = marks[start] || null;
        let end = start + 1;
        while (end < plain.length && (marks[end] || null)?.name === mark?.name) end++;
        callback(plain.slice(start, end), mark, start);
        start = end;
    }
}

export function serializeHighlights(plain, marks) {
    let result = "";
    forEachHighlightRun(plain, marks, (text, mark) => {
        result +=
            mark ?
                text
                    .split("\n")
                    .map((line) => (line ? `<${mark.name}>${line}</${mark.name}>` : ""))
                    .join("\n")
            :   text;
    });
    return result;
}

export function carryHighlights(plain, marks, nextPlain) {
    const nextMarks = [];
    let cursor = 0;
    for (const char of nextPlain.split("")) {
        const found = char === "\n" ? -1 : plain.indexOf(char, cursor);
        nextMarks.push(found < 0 ? null : marks[found] || null);
        if (found >= 0) cursor = found + 1;
    }
    return nextMarks;
}

export function findMark(marks, start, end) {
    for (let i = start; i < end; i++) {
        if (marks[i]) return marks[i];
    }
    return null;
}
