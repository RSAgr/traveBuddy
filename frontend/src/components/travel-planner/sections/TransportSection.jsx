import { Train, Clock, ExternalLink, Car, Plane, Bus, MapPin } from "lucide-react";

const MODE_ICON = { flight: Plane, train: Train, bus: Bus, cab: Car };

function formatTime(iso) {
    if (!iso) return "";
    try {
        const d = new Date(iso);
        return d.toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
        });
    } catch {
        return iso;
    }
}

function formatDate(iso) {
    if (!iso) return "";
    try {
        const d = new Date(iso);
        return d.toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
        });
    } catch {
        return iso;
    }
}

function duration(dep, arr) {
    if (!dep || !arr) return "";
    try {
        const ms = new Date(arr).getTime() - new Date(dep).getTime();
        if (ms <= 0) return "";
        const h = Math.floor(ms / 3600000);
        const m = Math.round((ms % 3600000) / 60000);
        return `${h}h ${m}m`;
    } catch {
        return "";
    }
}

function TransportCard({ t, kind }) {
    const Icon = MODE_ICON[t.mode] ?? (kind === "cab" ? Car : Train);
    return (
        <div className="tp-transport-card group">
            <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 rounded-lg bg-[#FF5A1F]/10 flex items-center justify-center">
                    <Icon className="w-4 h-4 text-[#FF5A1F]" />
                </div>
                <span className="font-semibold text-sm text-gray-800 dark:text-gray-100 truncate">
                    {t.name}
                </span>
            </div>

            {t.departure_from_source && (
                <div className="mb-2">
                    <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                        <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                            {formatTime(t.departure_from_source)}
                        </span>
                        <span className="flex flex-1 items-center gap-1 text-[11px] text-gray-400">
                            <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
                            <Clock className="w-3 h-3" />
                            {duration(t.departure_from_source, t.arrival_at_destination)}
                            <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
                        </span>
                        <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                            {formatTime(t.arrival_at_destination)}
                        </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-gray-400">
                        <span>{formatDate(t.departure_from_source)}</span>
                        <span>{formatDate(t.arrival_at_destination)}</span>
                    </div>
                </div>
            )}

            {(t.boarding_point || t.drop_point) && (
                <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400 mb-2">
                    <MapPin className="w-3.5 h-3.5 mt-px shrink-0" />
                    <span>
                        {t.boarding_point}
                        {t.boarding_point && t.drop_point ? " → " : ""}
                        {t.drop_point}
                    </span>
                </p>
            )}

            {t.description && (
                <p className="text-sm text-gray-700 dark:text-gray-300 mb-3 leading-relaxed">
                    {t.description}
                </p>
            )}

            <div className="flex items-center justify-between mt-auto pt-2 border-t border-gray-100 dark:border-gray-800">
                <span className="font-bold text-[#FF5A1F] text-sm">
                    ₹{Number(t.price).toLocaleString("en-IN")}
                    <span className="ml-1 text-xs font-normal text-gray-400">per person</span>
                </span>
                {t.booking_link && t.booking_link !== "#" && (
                    <a
                        href={t.booking_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                        View option <ExternalLink className="w-3 h-3" />
                    </a>
                )}
            </div>
        </div>
    );
}

export default function TransportSection({ title, transports }) {
    const cabs = transports.cabs ?? [];
    const trains = transports.trains ?? [];
    if (cabs.length === 0 && trains.length === 0) return null;

    return (
        <section className="tp-section">
            <h2 className="tp-section-title">{title}</h2>
            <div className="tp-hscroll">
                {cabs.map((c, i) => (
                    <TransportCard key={`c-${i}`} t={c} kind="cab" />
                ))}
                {trains.map((t, i) => (
                    <TransportCard key={`t-${i}`} t={t} kind="train" />
                ))}
            </div>
        </section>
    );
}
