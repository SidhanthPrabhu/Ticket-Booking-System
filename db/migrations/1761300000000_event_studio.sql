-- Up Migration
UPDATE events SET category = CASE
 WHEN lower(category) IN ('movie','movies','cinema') THEN 'MOVIE'
 WHEN lower(category) IN ('stand_up','stand-up','comedy','stand up') THEN 'STAND_UP'
 ELSE 'CONCERT' END;
ALTER TABLE events ALTER COLUMN category SET DEFAULT 'CONCERT', ALTER COLUMN category SET NOT NULL;
ALTER TABLE events ADD CONSTRAINT event_category CHECK(category IN ('MOVIE','STAND_UP','CONCERT'));
ALTER TABLE events ADD COLUMN promoted boolean NOT NULL DEFAULT false,
 ADD COLUMN sponsor_name varchar(120),
 ADD COLUMN promotion_priority integer NOT NULL DEFAULT 0 CHECK(promotion_priority BETWEEN 0 AND 100),
 ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0),
 ADD CONSTRAINT event_sponsor CHECK(sponsor_name IS NULL OR (promoted AND length(trim(sponsor_name))>0));
ALTER TABLE venues ADD COLUMN venue_type text NOT NULL DEFAULT 'AUDITORIUM' CHECK(venue_type IN ('AUDITORIUM','CINEMA','CLUB','OPEN_AIR')),
 ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
CREATE INDEX promoted_events ON events(promotion_priority DESC,created_at DESC,id DESC) WHERE promoted;
CREATE INDEX event_booking_desk ON bookings(performance_id,created_at DESC,id DESC);

-- Historical bookings may have no phone. Enforce the new rule for INSERTs without
-- blocking recovery/status updates of those historical rows or inventing contacts.
CREATE FUNCTION require_booking_phone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.contact_phone_e164 IS NULL THEN
  RAISE EXCEPTION 'A booking requires a contact phone' USING ERRCODE='23514', CONSTRAINT='booking_phone_required';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_phone_required BEFORE INSERT ON bookings FOR EACH ROW EXECUTE FUNCTION require_booking_phone();

-- Down Migration
DROP TRIGGER booking_phone_required ON bookings;
DROP FUNCTION require_booking_phone();
DROP INDEX event_booking_desk;
DROP INDEX promoted_events;
ALTER TABLE venues DROP COLUMN venue_type, DROP COLUMN version;
ALTER TABLE events DROP CONSTRAINT event_sponsor, DROP COLUMN promoted, DROP COLUMN sponsor_name, DROP COLUMN promotion_priority, DROP COLUMN version;
ALTER TABLE events DROP CONSTRAINT event_category, ALTER COLUMN category DROP NOT NULL, ALTER COLUMN category DROP DEFAULT;
