import { marked } from "marked";
import DOMPurify from "dompurify";

const PLACEHOLDER = "https://placehold.net/default.svg";
const PLACES_REGEX = /https:\/\/places\.googleapis\.com\/v1\/[^\s)]+/g;

/**
 * Convert a markdown reply to HTML. Google Places photo URLs are replaced
 * with a placeholder image.
 */
export async function responseToHtml(markdown) {
    if (!markdown) return "";

    markdown = markdown.replaceAll(PLACES_REGEX, PLACEHOLDER);
    markdown = markdown.replaceAll("cid=metasearch|googleflights", "cid=metasearch%7Cgoogleflights");
    return DOMPurify.sanitize(await marked.parse(markdown), {
        ALLOWED_TAGS: ["p", "br", "strong", "em", "ul", "ol", "li", "code", "pre", "a", "blockquote"],
        ALLOWED_ATTR: ["href", "title"],
    });
}
