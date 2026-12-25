-- A visitor may leave a phone number with the free practice test, so the team can call or message them.
alter table trial_leads add column if not exists phone varchar(30);
