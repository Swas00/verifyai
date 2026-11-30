const express = require("express");
const mongoose = require("mongoose");
const Blacklist = require("../models/Blacklist");
const { authMiddleware, requireAdmin } = require("../middleware/authMiddleware");

const router = express.Router();
router.use(authMiddleware, requireAdmin);

// The ml-service matches on surname (uppercase) + DOB stored as MRZ-style
// YYMMDD, so everything is normalised to that shape on the way in.
function normaliseDob(value) {
  const s = String(value || "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const [yy, mm, dd] = m ? [m[1].slice(2), m[2], m[3]] : (s.match(/^(\d{2})(\d{2})(\d{2})$/) || []).slice(1);
  if (!yy) return null;
  const month = Number(mm);
  const day = Number(dd);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${yy}${mm}${dd}`;
}

function parseBody(body) {
  const surname = String(body.surname || "").trim().toUpperCase();
  const dob = normaliseDob(body.date_of_birth);
  const reason = body.reason == null ? "" : String(body.reason).trim();
  if (!surname || surname.length > 100) return { error: "surname is required (max 100 chars)" };
  if (!dob) return { error: "date_of_birth must be YYYY-MM-DD or YYMMDD" };
  if (reason.length > 500) return { error: "reason must be 500 chars or fewer" };
  return { value: { surname, date_of_birth: dob, reason } };
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

router.get("/", async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
  const filter = {};
  if (req.query.q) filter.surname = new RegExp("^" + escapeRegex(String(req.query.q).toUpperCase()));

  const [entries, total] = await Promise.all([
    Blacklist.find(filter).sort({ surname: 1, _id: 1 }).skip((page - 1) * limit).limit(limit),
    Blacklist.countDocuments(filter),
  ]);
  res.json({ entries, page, limit, total, pages: Math.ceil(total / limit) });
});

router.post("/", async (req, res) => {
  const { error, value } = parseBody(req.body);
  if (error) return res.status(400).json({ error });
  if (await Blacklist.exists({ surname: value.surname, date_of_birth: value.date_of_birth })) {
    return res.status(409).json({ error: "An entry with this surname and date of birth already exists" });
  }
  res.status(201).json(await Blacklist.create(value));
});

router.put("/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Entry not found" });
  const { error, value } = parseBody(req.body);
  if (error) return res.status(400).json({ error });
  const clash = await Blacklist.exists({
    surname: value.surname,
    date_of_birth: value.date_of_birth,
    _id: { $ne: req.params.id },
  });
  if (clash) return res.status(409).json({ error: "An entry with this surname and date of birth already exists" });
  const updated = await Blacklist.findByIdAndUpdate(req.params.id, value, { new: true });
  if (!updated) return res.status(404).json({ error: "Entry not found" });
  res.json(updated);
});

router.delete("/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Entry not found" });
  const deleted = await Blacklist.findByIdAndDelete(req.params.id);
  if (!deleted) return res.status(404).json({ error: "Entry not found" });
  res.status(204).end();
});

module.exports = router;
