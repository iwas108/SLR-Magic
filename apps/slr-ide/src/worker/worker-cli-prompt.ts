export async function promptHiddenPassword(promptText: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(promptText);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    if (typeof stdin.setRawMode === 'function') {
      stdin.setRawMode(true);
    }
    stdin.resume();
    stdin.setEncoding('utf8');

    let password = '';
    const onData = (ch: string) => {
      ch = String(ch);
      if (ch === '\n' || ch === '\r' || ch === '\u0004') {
        if (typeof stdin.setRawMode === 'function') {
          stdin.setRawMode(wasRaw ?? false);
        }
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(password);
      } else if (ch === '\u0003') {
        process.exit(130);
      } else if (ch === '\u0008' || ch === '\x7f') {
        if (password.length > 0) password = password.slice(0, -1);
      } else {
        password += ch;
      }
    };
    stdin.on('data', onData);
  });
}
