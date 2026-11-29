create table content_release_lock (id integer primary key);
insert into content_release_lock values (1);
create table content_releases (
  release_id varchar(32) primary key,
  digest varchar(64) not null,
  bank_id bigint not null,
  test_id bigint,
  published_at timestamp not null default current_timestamp
);
