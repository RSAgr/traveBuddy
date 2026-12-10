import { marked, Renderer } from "marked";

const renderer = new Renderer();
renderer.link = ({ href, title, text }) => {
    const titleAttr = title ? ` title="${title}"` : "";
    return `<a href="${href}"${titleAttr} target="_blank" rel="noopener noreferrer">${text}</a>`;
};
marked.use({ renderer });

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
    return await marked.parse(markdown);
}
