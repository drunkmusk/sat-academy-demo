-- Practice tests come in two packages. Tests named after a sitting (a month and a year, for example "Aug 2024") are
-- Package 2; every other test is Package 1. PracticeApi.packageOf applies the same rule to new tests.
alter table pt_tests add column if not exists package_no int default 1 not null;
update pt_tests set package_no=2
where regexp_like(name, '(^|[^a-z])(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)[ ._-]*20[0-9][0-9]([^0-9]|$)', 'i')
   or regexp_like(name, '(^|[^0-9])20[0-9][0-9][ ._-]*(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)([^a-z]|$)', 'i');
