function parseGermanDate(dateStr) {
    // Normalize and clean the input
    dateStr = dateStr
        .toString()
        .replace(/^'/, "") // remove leading apostrophe
        .replace(/,/g, "")
        .replace(/\s+/g, " ")
        .replace(/\u200B/g, "")
        .trim();

    const months = {
        Januar: 1,
        Jan: 1,
        January: 1,
        Februar: 2,
        Feb: 2,
        February: 2,
        März: 3,
        Mär: 3,
        March: 3,
        April: 4,
        Apr: 4,
        Mai: 5,
        May: 5,
        Juni: 6,
        Jun: 6,
        June: 6,
        Juli: 7,
        Jul: 7,
        July: 7,
        August: 8,
        Aug: 8,
        September: 9,
        Sep: 9,
        Oktober: 10,
        Okt: 10,
        October: 10,
        November: 11,
        Nov: 11,
        Dezember: 12,
        Dez: 12,
        December: 12
    };

    let day,
        month,
        year = new Date().getFullYear();

    // 1. ISO format with timestamp (2025-06-13 00:00:00)
    const isoTimeMatch = dateStr.match(
        /^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+\d{1,2}:\d{2}:\d{2})?$/
    );
    if (isoTimeMatch) {
        year = parseInt(isoTimeMatch[1], 10);
        month = parseInt(isoTimeMatch[2], 10);
        day = parseInt(isoTimeMatch[3], 10);
        return { day, month, year };
    }

    // 2. ISO format without time
    const isoMatch = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (isoMatch) {
        year = parseInt(isoMatch[1], 10);
        month = parseInt(isoMatch[2], 10);
        day = parseInt(isoMatch[3], 10);
        return { day, month, year };
    }

    // 3. German numeric (13.06.2025)
    const germanFormatMatch = dateStr.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (germanFormatMatch) {
        day = parseInt(germanFormatMatch[1], 10);
        month = parseInt(germanFormatMatch[2], 10);
        year = parseInt(germanFormatMatch[3], 10);
        return { day, month, year };
    }

    // 3b. German numeric with 2-digit year (13.06.25)
    const german2DigitYearMatch = dateStr.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2})$/);
    if (german2DigitYearMatch) {
        day = parseInt(german2DigitYearMatch[1], 10);
        month = parseInt(german2DigitYearMatch[2], 10);
        year = parseInt(german2DigitYearMatch[3], 10); // handled in formatDateTime
        return { day, month, year };
    }

    // 4. Short numeric like 13.06 or 06/13
    const simpleMatch = dateStr.match(/^(\d{1,2})([.\/])(\d{1,2})$/);
    if (simpleMatch) {
        const a = parseInt(simpleMatch[1], 10);
        const sep = simpleMatch[2];
        const b = parseInt(simpleMatch[3], 10);
        if (a > 12 && b <= 12) {
            day = a;
            month = b;
        } else if (b > 12 && a <= 12) {
            day = b;
            month = a;
        } else if (sep === '/') {
            month = a;
            day = b;
        } else {
            day = a;
            month = b;
        }
        return { day, month, year };
    }

    // 5. Format like '22. Juli 2025' or 22. Juli 2025
    const dayMonthTextRegex = /^(\d{1,2})\.?\s+([A-Za-zäöüÄÖÜß]+)\s+(\d{4})$/i;
    const dayMonthTextMatch = dateStr.match(dayMonthTextRegex);
    if (dayMonthTextMatch) {
        day = parseInt(dayMonthTextMatch[1], 10);
        const monthName = dayMonthTextMatch[2];
        month = months[monthName];
        if (!month) throw new Error(`Unknown month: ${monthName}`);
        year = parseInt(dayMonthTextMatch[3], 10);
        return { day, month, year };
    }

    // 6. Month Day Year e.g., Mai 27 2025
    const monthFirstMatch = dateStr.match(
        /^([A-Za-zäöüÄÖÜß]+)\s+(\d{1,2})(?:\s+(\d{4}))?$/i
    );
    if (monthFirstMatch) {
        const monthName = monthFirstMatch[1];
        month = months[monthName];
        if (!month) throw new Error(`Unknown month: ${monthName}`);
        day = parseInt(monthFirstMatch[2], 10);
        if (monthFirstMatch[3]) year = parseInt(monthFirstMatch[3], 10);
        return { day, month, year };
    }

    // 7. Day.MonthName.Year e.g., 14.Juni.2025
    const dayMonthYearMatch = dateStr.match(
        /^(\d{1,2})\.([A-Za-zäöüÄÖÜß]+)\.(\d{4})$/i
    );
    if (dayMonthYearMatch) {
        day = parseInt(dayMonthYearMatch[1], 10);
        const monthName = dayMonthYearMatch[2];
        month = months[monthName];
        if (!month) throw new Error(`Unknown month: ${monthName}`);
        year = parseInt(dayMonthYearMatch[3], 10);
        return { day, month, year };
    }

    throw new Error(`Unrecognized date format: ${dateStr}`);
}

function formatDateTime(dateObj, timeStr) {
    let { day, month, year } = dateObj;
    if (year < 100) {
        year += 2000;
    }

    // Construct date in YYYY-MM-DD format
    const formattedDate = `${year}-${String(month).padStart(2, "0")}-${String(
        day
    ).padStart(2, "0")}`;

    // Regex for valid time: HH:mm or HH:mm:ss (24-hour)
    const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

    let formattedTime;
    const ts = (timeStr || "").trim();
    if (ts && timeRegex.test(ts)) {
        // If time is HH:mm, append ":00"
        formattedTime = ts.length === 5 ? `${ts}:00` : ts;
    } else {
        formattedTime = "00:00:00";
    }

    return `${formattedDate} ${formattedTime}`;
}

function createTimestamp(date, time) {
    const parsedDate = parseGermanDate(date);
    if (parsedDate.month > 12) {
        throw new Error("invalid date format");
    }
    return formatDateTime(parsedDate, time);
}

module.exports = { createTimestamp };
