const small = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const scales = { thousand: 1000, lakh: 100000, lakhs: 100000 };

function count(text) {
    if (/^\d+$/.test(text)) return Number(text);
    if (small.includes(text)) return small.indexOf(text);
    const [ten, unit, extra] = text.split(" ");
    if (!extra && tens.includes(ten) && (!unit || small.slice(1, 10).includes(unit))) {
        return (tens.indexOf(ten) + 2) * 10 + (unit ? small.indexOf(unit) : 0);
    }
    return NaN;
}

function hundreds(text) {
    const parts = text.split(" hundred");
    if (parts.length === 1) return count(text);
    if (parts.length !== 2 || !/^(?: and)?(?: .+)?$/.test(parts[1])) return NaN;
    const base = count(parts[0]);
    const rest = parts[1] ? count(parts[1].replace(/^(?: and)? /, "")) : 0;
    return base >= 1 && base <= 9 && rest < 100 ? base * 100 + rest : NaN;
}

export function budgetAmount(text) {
    let words = text.toLowerCase().trim().replace(/[.!?]$/, "")
        .replace(/^(?:(?:change |update |set |increase )?(?:my |the )?(?:total )?budget(?: is| to)?\s*[:=]?\s*)/, "")
        .replace(/^(?:₹|inr|rs\.?)\s*/, "").replace(/\s*(?:rupees?|inr)$/, "")
        .replace(/([a-z])-([a-z])/g, "$1 $2").replace(/\s+/g, " ").trim();
    if (/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})$/.test(words)) {
        words = words.replaceAll(",", "");
    }
    const parts = words.split(/ (lakhs?|thousand)\b/);
    let amount = 0;
    let limit = Infinity;
    for (let i = 0; i < parts.length - 1; i += 2) {
        const scale = scales[parts[i + 1]];
        const n = hundreds(parts[i].trim());
        if (!(n > 0 && n * scale < limit)) return null;
        amount += n * scale;
        limit = scale;
    }
    const tail = parts.at(-1).trim().replace(/^and /, "");
    const rest = tail ? hundreds(tail) : 0;
    amount += rest;
    return rest < limit && Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

const months = "january february march april may june july august september october november december".split(" ");
const ordinals = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(" ");
function calendarWords(text) {
    return text.replace(/\b(?:twenty[- ]|thirty[- ])?[a-z]+\b/g, word => {
        const [unit, prefix] = word.split(/[ -]/).reverse();
        const day = ordinals.indexOf(unit) + 1;
        if (day) return String(day + (prefix === "twenty" ? 20 : prefix === "thirty" ? 30 : 0));
        if (unit === "thirtieth") return "30";
        return months.find(month => month.slice(0, 3) === word) || word;
    });
}
function addDays(iso, days) {
    const date = new Date(iso + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function tripDate(text, today, start) {
    if (text === "today") return today;
    if (text === "tomorrow") return addDays(today, 1);
    const duration = /^(.+) days? later$/.exec(text);
    if (duration && start) {
        const days = count(duration[1]);
        return days >= 1 && days <= 365 ? addDays(start, days) : null;
    }
    if (/^\d{4}-\d\d-\d\d$/.test(text)) {
        const date = new Date(text + "T00:00:00Z");
        return !isNaN(date.getTime()) && date.toISOString().startsWith(text) ? text : null;
    }
    const match = /^(?:([a-z]+) (\d{1,2})|(\d{1,2}) ([a-z]+))(?: (\d{4}))?$/.exec(
        calendarWords(text).replace(/(\d)(st|nd|rd|th)\b/, "$1").replace(" of ", " ").replace(",", "")
    );
    if (!match) return null;
    const month = months.indexOf(match[1] || match[4]) + 1;
    const day = Number(match[2] || match[3]);
    if (!month || !day) return null;
    const anchor = start || today;
    let year = Number(match[5] || anchor.slice(0, 4));
    const suffix = "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    if (!match[5] && year + suffix < anchor) year++;
    const iso = year + suffix;
    return year >= 1000 && year <= 9999 && addDays(iso, 0) === iso ? iso : null;
}

// Return a patch for the existing form. Never send a transcript directly.
export function parseAnswer(field, transcript, draft, today) {
    const raw = transcript.trim().replace(/[.!?]$/, "").trim();
    const text = raw.toLowerCase().replace(/\s+/g, " ");
    switch (field) {
        case "route": {
            const cities = raw.replace(/^(?:(?:i want to (?:travel|go)|i['’]m travelling) )?from\s+/i, "").split(/\s+to\s+/i);
            if (cities.length !== 2 || !cities.every(city => /\p{L}/u.test(city))) return null;
            const [startingPoint, destination] = cities;
            return startingPoint.toLowerCase() !== destination.toLowerCase() ? { startingPoint, destination } : null;
        }
        case "startDate": {
            const startDate = tripDate(text, today);
            return startDate >= today ? { startDate } : null;
        }
        case "endDate": {
            const endDate = tripDate(text, today, draft.startDate);
            return endDate > draft.startDate ? { endDate } : null;
        }
        case "party": {
            const match = /^(.+?) adults?(?:,? (?:and )?(.+) (?:kids?|children|child))?$/.exec(text);
            const adults = count(match ? match[1] : text);
            const children = match?.[2] ? count(match[2]) : 0;
            return Number.isSafeInteger(adults + children) && adults >= 1 && children >= 0 ? { adults, children } : null;
        }
        case "budget": {
            const amount = budgetAmount(text);
            return amount ? { budget: String(amount) } : null;
        }
        case "preferences":
            return { preferences: /^(none|skip|no|no preferences?)$/.test(text) ? "" : raw };
        default:
            return null;
    }
}

export function spokenReply(markdown) {
    const reply = markdown.includes("Demo mode") ? markdown.replace(/Your trip is booked!/i, "Your simulated trip is booked!") : markdown;
    return reply
        .replace(/₹([\d,]+)/g, "$1 rupees")
        .replace(/[*_`#]/g, "").replace(/^- /gm, "").replace(/\n+/g, ". ").replace(/\s+/g, " ").trim();
}
