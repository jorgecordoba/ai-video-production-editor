/** What every open page is told. The program around the services says how it reaches them: windows (main.js) or event streams (server/). */
let send = () => undefined;
const setBroadcast = (fn) => { send = fn; };
const broadcast = (channel, payload) => send(channel, payload);

module.exports = { setBroadcast, broadcast };
