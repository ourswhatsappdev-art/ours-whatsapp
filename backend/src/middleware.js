function requireAuth(req, res, next) {
  if (!req.session?.userId) return res.status(401).json({ error: 'Not logged in' })
  next()
}

function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source])
    if (!result.success) {
      return res.status(400).json({ error: result.error.issues[0]?.message || 'Invalid input' })
    }
    req[source] = result.data
    next()
  }
}

module.exports = { requireAuth, validate }
