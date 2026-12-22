/** The link inside whatever was pasted (stores share «name + link»). */
export const linkIn = (s: string): string | null => { const m = s.match(/https?:\/\/[^\s<>"]+/i); return m ? m[0].replace(/^http:/i, 'https:') : /^[\w-]+(\.[\w-]+)+\/\S+$/.test(s.trim()) ? `https://${s.trim()}` : null; };
