-- Template 1.7: listing types and search-engine details.
-- Categories and listings get a type (vehicle, electronics, service…; '' = inherit); listings get
-- their type's detail fields (attrs, JSON {key: text}) and questions and answers (faqs, JSON [[q, a]]).
-- Categories get an introduction shown on their page and to search engines.
ALTER TABLE categories ADD COLUMN kind TEXT NOT NULL DEFAULT '';
ALTER TABLE categories ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN kind TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN attrs TEXT NOT NULL DEFAULT '{}';
ALTER TABLE products ADD COLUMN faqs TEXT NOT NULL DEFAULT '[]';
-- Filter values: the details in one standard wording ({"transmission": "auto", "make": "toyota"}), set by the app.
ALTER TABLE products ADD COLUMN facets TEXT NOT NULL DEFAULT '{}';

-- Search also covers detail fields, specification values and questions ("automatic", "2019", "16 GB").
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
  FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE 1 = 1;
