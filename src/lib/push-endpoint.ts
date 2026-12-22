// The push services of Chrome and Edge on Android, Firefox, Safari, and Edge on Windows.
const PUSH_HOSTS =
  /^(fcm\.googleapis\.com|[\w-]+\.push\.services\.mozilla\.com|[\w-]+\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/

// The server sends requests to the endpoint a browser reports, so only the known push
// services are accepted, never an address in the server's own network.
export function isPushEndpoint(value: string) {
  const url = URL.parse(value)
  return (
    url?.protocol === 'https:' &&
    url.port === '' &&
    PUSH_HOSTS.test(url.hostname)
  )
}
