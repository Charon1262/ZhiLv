-- =====================================================================
-- 后台最小鉴权种子（可重复执行）
-- 默认超管：admin / admin12345（开发环境，上线前必须改）
-- =====================================================================

-- 权限点
insert into admin_permission (code, name, module)
select v.code, v.name, v.module
  from (values
    ('dashboard.read',      '查看数据看板',   'governance'),
    ('content.poi.read',    '查看内容',       'content'),
    ('content.poi.update',  '编辑内容',       'content'),
    ('content.poi.create',  '新增内容',       'content'),
    ('content.poi.calibrate','校准字段',      'content'),
    ('content.poi.publish', '上下架内容',     'content'),
    ('content.issue.read',  '查看待校准清单', 'content'),
    ('content.issue.handle','处理待校准项',   'content'),
    ('content.sync.trigger','触发三方同步',   'content'),
    ('content.sync.read',   '查看同步批次',   'content'),
    ('content.tag.manage',  '维护标签与理由', 'content'),
    ('content.tip.manage',  '维护贴士素材',   'content'),
    ('content.link.manage', '维护外链',       'content'),
    ('gov.user.read',       '查看游客账号',   'governance'),
    ('gov.user.manage',     '停用/解封账号',  'governance'),
    ('gov.admin.manage',    '管理后台账号',   'governance'),
    ('gov.audit.read',      '查看操作日志',   'governance')
  ) as v(code, name, module)
 where not exists (select 1 from admin_permission p where p.code = v.code);

-- 角色
insert into admin_role (code, name, description)
select v.code, v.name, v.description
  from (values
    ('superadmin', '超级管理员', '全部权限'),
    ('editor',     '内容运营',   '内容库、标签、贴士、外链')
  ) as v(code, name, description)
 where not exists (select 1 from admin_role r where r.code = v.code);

-- 角色授权：superadmin 全量，editor 仅内容相关
insert into role_permission (role_id, permission_id)
select r.id, p.id
  from admin_role r
  join admin_permission p on r.code = 'superadmin'
 where not exists (
   select 1 from role_permission x where x.role_id = r.id and x.permission_id = p.id
 );

insert into role_permission (role_id, permission_id)
select r.id, p.id
  from admin_role r
  join admin_permission p on r.code = 'editor' and p.code like 'content.%'
 where not exists (
   select 1 from role_permission x where x.role_id = r.id and x.permission_id = p.id
 );

-- 默认超管账号（密码 admin12345，scrypt）
insert into admin_user (username, password_hash, display_name, status)
select 'admin', 'scrypt$84e066753bc272e7a80360e1ff5ee866$cd6b120fb3df8c7b5511cd0b7ed64677d7a3a8f0b3580c4dd33b276628af9de1966dfb248fe19a6b27fdb0d9fb3de83329aa2b9ed59454fc44154c663e97e264', '管理员', 'active'
 where not exists (select 1 from admin_user u where u.username = 'admin');

insert into admin_user_role (admin_user_id, role_id)
select u.id, r.id
  from admin_user u
  join admin_role r on r.code = 'superadmin'
 where u.username = 'admin'
   and not exists (select 1 from admin_user_role x where x.admin_user_id = u.id and x.role_id = r.id);
-- 内容运营账号（用于验证权限隔离：没有 dashboard.read）
insert into admin_user (username, password_hash, display_name, status)
select 'editor', 'scrypt$84e066753bc272e7a80360e1ff5ee866$cd6b120fb3df8c7b5511cd0b7ed64677d7a3a8f0b3580c4dd33b276628af9de1966dfb248fe19a6b27fdb0d9fb3de83329aa2b9ed59454fc44154c663e97e264', '内容运营', 'active'
 where not exists (select 1 from admin_user u where u.username = 'editor');

insert into admin_user_role (admin_user_id, role_id)
select u.id, r.id
  from admin_user u
  join admin_role r on r.code = 'editor'
 where u.username = 'editor'
   and not exists (select 1 from admin_user_role x where x.admin_user_id = u.id and x.role_id = r.id);