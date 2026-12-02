-- Full-text search across goals, lessons, tutor chats, the planning chat and materials.
-- Custom migration (drizzle-kit can't express FTS5 virtual tables or triggers), so these
-- tables are not in src/main/db/schema.ts; they are maintained only by the triggers below
-- and read by src/main/db/searchRepo.ts.
--
-- search_docs maps each indexed row (kind + its id) to the FTS rowid, so a trigger can find
-- and update one document directly instead of scanning the index.
CREATE TABLE `search_docs` (
	`id` integer PRIMARY KEY,
	`kind` text NOT NULL,
	`ref_id` text NOT NULL,
	`goal_id` text NOT NULL,
	`lesson_id` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `search_docs_ref_idx` ON `search_docs` (`kind`, `ref_id`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `search_fts` USING fts5(title, body, tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3');
--> statement-breakpoint

-- goals -------------------------------------------------------------------
CREATE TRIGGER `search_goals_ai` AFTER INSERT ON `goals` BEGIN
	INSERT INTO search_docs (kind, ref_id, goal_id) VALUES ('goal', new.id, new.id);
	INSERT INTO search_fts (rowid, title, body)
		VALUES ((SELECT id FROM search_docs WHERE kind = 'goal' AND ref_id = new.id), new.title, new.description);
END;
--> statement-breakpoint
CREATE TRIGGER `search_goals_au` AFTER UPDATE OF title, description ON `goals` BEGIN
	UPDATE search_fts SET title = new.title, body = new.description
		WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'goal' AND ref_id = new.id);
END;
--> statement-breakpoint
CREATE TRIGGER `search_goals_ad` AFTER DELETE ON `goals` BEGIN
	DELETE FROM search_fts WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'goal' AND ref_id = old.id);
	DELETE FROM search_docs WHERE kind = 'goal' AND ref_id = old.id;
END;
--> statement-breakpoint

-- lessons (title + objective + written content) ------------------------------
CREATE TRIGGER `search_lessons_ai` AFTER INSERT ON `lessons` BEGIN
	INSERT INTO search_docs (kind, ref_id, goal_id, lesson_id) VALUES ('lesson', new.id, new.goal_id, new.id);
	INSERT INTO search_fts (rowid, title, body)
		VALUES ((SELECT id FROM search_docs WHERE kind = 'lesson' AND ref_id = new.id), new.title,
			new.objective || char(10) || coalesce(new.content_markdown, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `search_lessons_au` AFTER UPDATE OF title, objective, content_markdown ON `lessons` BEGIN
	UPDATE search_fts SET title = new.title, body = new.objective || char(10) || coalesce(new.content_markdown, '')
		WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'lesson' AND ref_id = new.id);
END;
--> statement-breakpoint
CREATE TRIGGER `search_lessons_ad` AFTER DELETE ON `lessons` BEGIN
	DELETE FROM search_fts WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'lesson' AND ref_id = old.id);
	DELETE FROM search_docs WHERE kind = 'lesson' AND ref_id = old.id;
END;
--> statement-breakpoint

-- tutor chat messages ---------------------------------------------------------
CREATE TRIGGER `search_chat_ai` AFTER INSERT ON `chat_messages` BEGIN
	INSERT INTO search_docs (kind, ref_id, goal_id, lesson_id)
		SELECT 'chat', new.id, l.goal_id, l.id FROM chats c JOIN lessons l ON l.id = c.lesson_id WHERE c.id = new.chat_id;
	INSERT INTO search_fts (rowid, title, body)
		SELECT d.id, '', new.content FROM search_docs d WHERE d.kind = 'chat' AND d.ref_id = new.id;
END;
--> statement-breakpoint
CREATE TRIGGER `search_chat_au` AFTER UPDATE OF content ON `chat_messages` BEGIN
	UPDATE search_fts SET body = new.content
		WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'chat' AND ref_id = new.id);
END;
--> statement-breakpoint
CREATE TRIGGER `search_chat_ad` AFTER DELETE ON `chat_messages` BEGIN
	DELETE FROM search_fts WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'chat' AND ref_id = old.id);
	DELETE FROM search_docs WHERE kind = 'chat' AND ref_id = old.id;
END;
--> statement-breakpoint

-- planning chat (text messages only; content grows while the planner streams) --------
CREATE TRIGGER `search_plan_ai` AFTER INSERT ON `plan_messages` WHEN new.kind = 'text' BEGIN
	INSERT INTO search_docs (kind, ref_id, goal_id) VALUES ('plan', new.id, new.goal_id);
	INSERT INTO search_fts (rowid, title, body)
		VALUES ((SELECT id FROM search_docs WHERE kind = 'plan' AND ref_id = new.id), '', new.content);
END;
--> statement-breakpoint
CREATE TRIGGER `search_plan_au` AFTER UPDATE OF content ON `plan_messages` WHEN new.kind = 'text' BEGIN
	UPDATE search_fts SET body = new.content
		WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'plan' AND ref_id = new.id);
END;
--> statement-breakpoint
CREATE TRIGGER `search_plan_ad` AFTER DELETE ON `plan_messages` BEGIN
	DELETE FROM search_fts WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'plan' AND ref_id = old.id);
	DELETE FROM search_docs WHERE kind = 'plan' AND ref_id = old.id;
END;
--> statement-breakpoint

-- materials (name + description + the first 200k characters of their text) ----------
CREATE TRIGGER `search_materials_ai` AFTER INSERT ON `goal_materials` BEGIN
	INSERT INTO search_docs (kind, ref_id, goal_id) VALUES ('material', new.id, new.goal_id);
	INSERT INTO search_fts (rowid, title, body)
		VALUES ((SELECT id FROM search_docs WHERE kind = 'material' AND ref_id = new.id), new.name,
			new.description || char(10) || substr(coalesce(new.text_content, ''), 1, 200000));
END;
--> statement-breakpoint
CREATE TRIGGER `search_materials_au` AFTER UPDATE OF name, description, text_content ON `goal_materials` BEGIN
	UPDATE search_fts SET title = new.name,
		body = new.description || char(10) || substr(coalesce(new.text_content, ''), 1, 200000)
		WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'material' AND ref_id = new.id);
END;
--> statement-breakpoint
CREATE TRIGGER `search_materials_ad` AFTER DELETE ON `goal_materials` BEGIN
	DELETE FROM search_fts WHERE rowid = (SELECT id FROM search_docs WHERE kind = 'material' AND ref_id = old.id);
	DELETE FROM search_docs WHERE kind = 'material' AND ref_id = old.id;
END;
--> statement-breakpoint

-- backfill existing rows --------------------------------------------------------
INSERT INTO search_docs (kind, ref_id, goal_id) SELECT 'goal', id, id FROM goals;
--> statement-breakpoint
INSERT INTO search_docs (kind, ref_id, goal_id, lesson_id) SELECT 'lesson', id, goal_id, id FROM lessons;
--> statement-breakpoint
INSERT INTO search_docs (kind, ref_id, goal_id, lesson_id)
	SELECT 'chat', m.id, l.goal_id, l.id FROM chat_messages m JOIN chats c ON c.id = m.chat_id JOIN lessons l ON l.id = c.lesson_id;
--> statement-breakpoint
INSERT INTO search_docs (kind, ref_id, goal_id) SELECT 'plan', id, goal_id FROM plan_messages WHERE kind = 'text';
--> statement-breakpoint
INSERT INTO search_docs (kind, ref_id, goal_id) SELECT 'material', id, goal_id FROM goal_materials;
--> statement-breakpoint
INSERT INTO search_fts (rowid, title, body)
	SELECT d.id, g.title, g.description FROM search_docs d JOIN goals g ON g.id = d.ref_id WHERE d.kind = 'goal';
--> statement-breakpoint
INSERT INTO search_fts (rowid, title, body)
	SELECT d.id, l.title, l.objective || char(10) || coalesce(l.content_markdown, '')
	FROM search_docs d JOIN lessons l ON l.id = d.ref_id WHERE d.kind = 'lesson';
--> statement-breakpoint
INSERT INTO search_fts (rowid, title, body)
	SELECT d.id, '', m.content FROM search_docs d JOIN chat_messages m ON m.id = d.ref_id WHERE d.kind = 'chat';
--> statement-breakpoint
INSERT INTO search_fts (rowid, title, body)
	SELECT d.id, '', p.content FROM search_docs d JOIN plan_messages p ON p.id = d.ref_id WHERE d.kind = 'plan';
--> statement-breakpoint
INSERT INTO search_fts (rowid, title, body)
	SELECT d.id, m.name, m.description || char(10) || substr(coalesce(m.text_content, ''), 1, 200000)
	FROM search_docs d JOIN goal_materials m ON m.id = d.ref_id WHERE d.kind = 'material';
