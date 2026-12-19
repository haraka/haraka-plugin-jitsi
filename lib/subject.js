const MAX_SUBJECT = 120

/**
 * The meeting's title as a Jitsi URL setting. A room name has to be unique and unguessable, so it reads as gibberish;
 * `config.subject` is what Jitsi shows instead. It rides in the fragment: the title never reaches a server.
 *
 * @param {string} title
 * @returns {string} '' when there is no title
 */
export const subjectFragment = (title) => {
  const subject = [...title.trim()].slice(0, MAX_SUBJECT).join('')
  return subject === ''
    ? ''
    : `#config.subject=${encodeURIComponent(JSON.stringify(subject))}`
}
