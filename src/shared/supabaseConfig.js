"use strict";

// Supabase project for Mayhem Notes accounts and friend tracking.
// The publishable and anon keys are client-safe public keys; access is enforced
// by row level security in the database. Never put the service_role or secret key here.
// See supabase/README.md.

const SUPABASE_URL = "https://koemyzbfqacseakpihpz.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_W3uQWvpj0PwR-p89X7lVOw_j3lwUDGQ";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtvZW15emJmcWFjc2Vha3BpaHB6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg4NDA5MjksImV4cCI6MjExNDQxNjkyOX0.-DVfmPkWkqKBhSuaU2-35oouZ78Rs5qwF4XMIxBYoZo";

module.exports = {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_ANON_KEY,
};
