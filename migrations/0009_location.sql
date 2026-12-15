-- Listing location (template 1.11): where each listing is. A listing with neither state nor town
-- shows the store's own place (Search & AI). place_text (town and both state names) is kept by the
-- app and added to the search index, so "kereta kota bharu" or "pulau pinang" find listings there.
ALTER TABLE products ADD COLUMN state TEXT NOT NULL DEFAULT '';      -- state code (src/lib/location.ts) or ''
ALTER TABLE products ADD COLUMN town TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN address TEXT NOT NULL DEFAULT '';    -- shown only when filled in
ALTER TABLE products ADD COLUMN map_url TEXT NOT NULL DEFAULT '';    -- https only
ALTER TABLE products ADD COLUMN place_text TEXT NOT NULL DEFAULT '';
CREATE INDEX idx_products_pub_place ON products(published, state, town);

-- Search: the same triggers as 0006, with place_text added.
DROP TRIGGER products_fts_ai;
DROP TRIGGER products_fts_au;
DROP TRIGGER variants_fts_ai;
DROP TRIGGER variants_fts_au;
DROP TRIGGER variants_fts_ad;
DROP TRIGGER categories_fts_au;

CREATE TRIGGER products_fts_ai AFTER INSERT ON products BEGIN
  INSERT INTO products_fts(rowid, title, summary, description, sku, category, extra)
  SELECT p.id, p.title, p.summary, p.description, p.sku, COALESCE(c.name, ''),
    COALESCE((SELECT group_concat(v.option1 || ' ' || v.option2 || ' ' || v.sku, ' ') FROM product_variants v WHERE v.product_id = p.id), '')
    || ' ' || COALESCE((SELECT group_concat(j.value, ' ') FROM json_each(CASE WHEN json_valid(p.attrs) THEN p.attrs ELSE '{}' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.specs) THEN p.specs ELSE '[]' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[0]') || ' ' || json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.faqs) THEN p.faqs ELSE '[]' END) j), '')
    || ' ' || p.place_text
  FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = NEW.id;
END;
CREATE TRIGGER products_fts_au AFTER UPDATE ON products BEGIN
  DELETE FROM products_fts WHERE rowid = OLD.id;
  INSERT INTO products_fts(rowid, title, summary, description, sku, category, extra)
  SELECT p.id, p.title, p.summary, p.description, p.sku, COALESCE(c.name, ''),
    COALESCE((SELECT group_concat(v.option1 || ' ' || v.option2 || ' ' || v.sku, ' ') FROM product_variants v WHERE v.product_id = p.id), '')
    || ' ' || COALESCE((SELECT group_concat(j.value, ' ') FROM json_each(CASE WHEN json_valid(p.attrs) THEN p.attrs ELSE '{}' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.specs) THEN p.specs ELSE '[]' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[0]') || ' ' || json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.faqs) THEN p.faqs ELSE '[]' END) j), '')
    || ' ' || p.place_text
  FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = NEW.id;
END;
CREATE TRIGGER variants_fts_ai AFTER INSERT ON product_variants BEGIN
  DELETE FROM products_fts WHERE rowid = NEW.product_id;
  INSERT INTO products_fts(rowid, title, summary, description, sku, category, extra)
  SELECT p.id, p.title, p.summary, p.description, p.sku, COALESCE(c.name, ''),
    COALESCE((SELECT group_concat(v.option1 || ' ' || v.option2 || ' ' || v.sku, ' ') FROM product_variants v WHERE v.product_id = p.id), '')
    || ' ' || COALESCE((SELECT group_concat(j.value, ' ') FROM json_each(CASE WHEN json_valid(p.attrs) THEN p.attrs ELSE '{}' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.specs) THEN p.specs ELSE '[]' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[0]') || ' ' || json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.faqs) THEN p.faqs ELSE '[]' END) j), '')
    || ' ' || p.place_text
  FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = NEW.product_id;
END;
CREATE TRIGGER variants_fts_au AFTER UPDATE ON product_variants BEGIN
  DELETE FROM products_fts WHERE rowid = NEW.product_id;
  INSERT INTO products_fts(rowid, title, summary, description, sku, category, extra)
  SELECT p.id, p.title, p.summary, p.description, p.sku, COALESCE(c.name, ''),
    COALESCE((SELECT group_concat(v.option1 || ' ' || v.option2 || ' ' || v.sku, ' ') FROM product_variants v WHERE v.product_id = p.id), '')
    || ' ' || COALESCE((SELECT group_concat(j.value, ' ') FROM json_each(CASE WHEN json_valid(p.attrs) THEN p.attrs ELSE '{}' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.specs) THEN p.specs ELSE '[]' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[0]') || ' ' || json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.faqs) THEN p.faqs ELSE '[]' END) j), '')
    || ' ' || p.place_text
  FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = NEW.product_id;
END;
CREATE TRIGGER variants_fts_ad AFTER DELETE ON product_variants BEGIN
  DELETE FROM products_fts WHERE rowid = OLD.product_id;
  INSERT INTO products_fts(rowid, title, summary, description, sku, category, extra)
  SELECT p.id, p.title, p.summary, p.description, p.sku, COALESCE(c.name, ''),
    COALESCE((SELECT group_concat(v.option1 || ' ' || v.option2 || ' ' || v.sku, ' ') FROM product_variants v WHERE v.product_id = p.id), '')
    || ' ' || COALESCE((SELECT group_concat(j.value, ' ') FROM json_each(CASE WHEN json_valid(p.attrs) THEN p.attrs ELSE '{}' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.specs) THEN p.specs ELSE '[]' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[0]') || ' ' || json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.faqs) THEN p.faqs ELSE '[]' END) j), '')
    || ' ' || p.place_text
  FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = OLD.product_id;
END;
CREATE TRIGGER categories_fts_au AFTER UPDATE OF name ON categories BEGIN
  DELETE FROM products_fts WHERE rowid IN (SELECT id FROM products WHERE category_id = NEW.id);
  INSERT INTO products_fts(rowid, title, summary, description, sku, category, extra)
  SELECT p.id, p.title, p.summary, p.description, p.sku, NEW.name,
    COALESCE((SELECT group_concat(v.option1 || ' ' || v.option2 || ' ' || v.sku, ' ') FROM product_variants v WHERE v.product_id = p.id), '')
    || ' ' || COALESCE((SELECT group_concat(j.value, ' ') FROM json_each(CASE WHEN json_valid(p.attrs) THEN p.attrs ELSE '{}' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.specs) THEN p.specs ELSE '[]' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[0]') || ' ' || json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.faqs) THEN p.faqs ELSE '[]' END) j), '')
    || ' ' || p.place_text
  FROM products p WHERE p.category_id = NEW.id;
END;

-- Re-index everything with the new text.
DELETE FROM products_fts;
INSERT INTO products_fts(rowid, title, summary, description, sku, category, extra)
  SELECT p.id, p.title, p.summary, p.description, p.sku, COALESCE(c.name, ''),
    COALESCE((SELECT group_concat(v.option1 || ' ' || v.option2 || ' ' || v.sku, ' ') FROM product_variants v WHERE v.product_id = p.id), '')
    || ' ' || COALESCE((SELECT group_concat(j.value, ' ') FROM json_each(CASE WHEN json_valid(p.attrs) THEN p.attrs ELSE '{}' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.specs) THEN p.specs ELSE '[]' END) j), '')
    || ' ' || COALESCE((SELECT group_concat(json_extract(j.value, '$[0]') || ' ' || json_extract(j.value, '$[1]'), ' ') FROM json_each(CASE WHEN json_valid(p.faqs) THEN p.faqs ELSE '[]' END) j), '')
    || ' ' || p.place_text
  FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE 1 = 1;
