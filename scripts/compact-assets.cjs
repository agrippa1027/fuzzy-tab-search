// Drop indentation from the embedded picker but preserve inline label spacing.
module.exports = (source) =>
  source
    .trim()
    .replace(/>\r?\n[ \t]*</g, "><")
    .replace(/\r?\n[ \t]*/g, " ");
