-- Seed a few global questions so the Test Builder question selector has content.
-- Run after schema: psql $DATABASE_URL -f backend/src/db/03_seed_global_questions.sql

INSERT INTO questions (id, org_id, owner_type, title, description, difficulty) VALUES
  ('10000000-0000-0000-0000-000000000001', NULL, 'SYSTEM', 'Explain JVM memory model: Stack vs Heap. When does StackOverflowError occur?', 'Describe the JVM memory model and explain when StackOverflowError is thrown.', 'medium'),
  ('10000000-0000-0000-0000-000000000002', NULL, 'SYSTEM', 'Write SQL to find the 2nd highest salary per department using window functions', 'Write a SQL query using window functions to get the second highest salary in each department.', 'hard'),
  ('10000000-0000-0000-0000-000000000003', NULL, 'SYSTEM', 'Coin Change DP - minimum coins to make amount X from N denominations', 'Implement the classic coin change problem using dynamic programming.', 'hard'),
  ('10000000-0000-0000-0000-000000000004', NULL, 'SYSTEM', 'Java autoboxing - output of Integer a = 127 vs 128 (Integer cache behavior)', 'Explain the output and behavior of Integer cache for values 127 and 128.', 'easy'),
  ('10000000-0000-0000-0000-000000000005', NULL, 'SYSTEM', 'Design a rate limiter (1000 req/sec per user) using Redis sliding window', 'Design and outline a rate limiter using the Redis sliding window algorithm.', 'hard'),
  ('10000000-0000-0000-0000-000000000006', NULL, 'SYSTEM', 'Find all pairs summing to target - optimize from O(n²) to O(n) with HashMap', 'Given an array and target sum, find all pairs that sum to target. Optimize to O(n).', 'medium')
ON CONFLICT (id) DO NOTHING;
