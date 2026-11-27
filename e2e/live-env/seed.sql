-- LIVE QA seed for the local schema cog_dop_qa. NEVER run against `cog` or any shared/production schema. Placeholder __HASH__ = BCrypt of the QA password (see README).
-- Order matters: reference data -> DoP client/site -> roles/users -> fake fleet -> reference rows that need module/sub_module.
USE cog_dop_qa;
SET FOREIGN_KEY_CHECKS=0;

-- reference data copied (read-only) from cog
INSERT INTO module (id,icon_path,is_mobile,name,path,sequence_number,type)
  SELECT id,icon_path,is_mobile,name,path,sequence_number,type FROM cog.module;
INSERT INTO sub_module (id,description,identifier,is_landing_page,is_mobile,name,sequence,group_by)
  SELECT id,description,identifier,is_landing_page,is_mobile,name,sequence,group_by FROM cog.sub_module;

-- DoP client + root site (same ids as the real DoP tenant, fake contact details)
INSERT INTO client (id,created_by,created_date,country_code,email,info,mobile,name,parent)
  VALUES (115,'ZZ-TEST',NOW(),'+91','zz-test@example.invalid','ZZ-TEST DopAdmin','0000000000','DopAdmin',NULL);
INSERT INTO site (id,created_by,created_date,description,location,name,pre_processing_enabled,status,time_zone,type,client_id,
                  is_refuel_by_barrel,utilization_hour,shifts_enabled,trip_planning_enabled,parent_site,category,trip_hour_enabled,
                  omnicomm_enabled,district,state,level,playback_within_geofence_only)
  VALUES (7392,'ZZ-TEST',NOW(),'ZZ-TEST Department of Posts - GPS Telematics','Parcel Directorate, New Delhi','Dop',0,'ACTIVE','+05:30','Industry',115,
          0,24,0,0,7392,'site',0,0,'New Delhi','Delhi',1,0);

-- roles: ROOT copied from cog (id 184), plus three QA roles
INSERT INTO role (id,created_by,created_date,description,is_customer_managed,name,client_id)
  SELECT id,'ZZ-TEST',NOW(),description,is_customer_managed,name,client_id FROM cog.role WHERE id=184;
INSERT INTO role (id,created_by,created_date,description,is_customer_managed,name,client_id) VALUES
  (9001,'ZZ-TEST',NOW(),'ZZ-TEST read only',1,'ZZ-TEST Viewer',115),
  (9002,'ZZ-TEST',NOW(),'ZZ-TEST read and write',1,'ZZ-TEST Operator',115),
  (9003,'ZZ-TEST',NOW(),'ZZ-TEST no access',1,'ZZ-TEST NoAccess',115);

INSERT INTO role_sub_module_mapping (is_delete_access,is_read_access,is_write_access,role_id,sub_module_id,is_favourite,is_visible_in_configurator)
  SELECT is_delete_access,is_read_access,is_write_access,role_id,sub_module_id,is_favourite,is_visible_in_configurator
  FROM cog.role_sub_module_mapping WHERE role_id=184;
INSERT INTO role_sub_module_mapping (is_delete_access,is_read_access,is_write_access,role_id,sub_module_id,is_favourite,is_visible_in_configurator)
  SELECT 0,1,0,9001,id,0,0 FROM sub_module WHERE identifier IN ('Alert','Fleet','Map','Asset','FLEET_DASHBOARD','Critical_Alerts','Fleet Report');
INSERT INTO role_sub_module_mapping (is_delete_access,is_read_access,is_write_access,role_id,sub_module_id,is_favourite,is_visible_in_configurator)
  SELECT 0,1,1,9002,id,0,0 FROM sub_module WHERE identifier IN ('Alert','Fleet','Map','Asset','FLEET_DASHBOARD','Critical_Alerts','Fleet Report');

-- users (password is the same QA-only test password for all; hash made locally)
INSERT INTO `user` (id,created_by,created_date,country_code,email,first_name,is_active,last_name,login_count,mobile,password,username,client_id,primary_role) VALUES
  (9001,'ZZ-TEST',NOW(),'+91','zz-admin@example.invalid','ZZ-TEST',1,'Admin',0,'0000000001','__HASH__','zz_admin',115,184),
  (9002,'ZZ-TEST',NOW(),'+91','zz-viewer@example.invalid','ZZ-TEST',1,'Viewer',0,'0000000002','__HASH__','zz_viewer',115,9001),
  (9003,'ZZ-TEST',NOW(),'+91','zz-operator@example.invalid','ZZ-TEST',1,'Operator',0,'0000000003','__HASH__','zz_operator',115,9002),
  (9004,'ZZ-TEST',NOW(),'+91','zz-noaccess@example.invalid','ZZ-TEST',1,'NoAccess',0,'0000000004','__HASH__','zz_noaccess',115,9003);
INSERT INTO user_role_mapping (role_id,user_id) VALUES (184,9001),(9001,9002),(9002,9003),(9003,9004);
INSERT INTO user_site_mapping (site_id,user_id) VALUES (7392,9001),(7392,9002),(7392,9003),(7392,9004);

SET FOREIGN_KEY_CHECKS=1;

USE cog_dop_qa;
SET FOREIGN_KEY_CHECKS=0;
SET SESSION cte_max_recursion_depth = 1000;

INSERT INTO site (id,created_by,created_date,description,location,name,pre_processing_enabled,status,time_zone,type,client_id,
                  is_refuel_by_barrel,utilization_hour,shifts_enabled,trip_planning_enabled,parent_site,category,trip_hour_enabled,
                  omnicomm_enabled,district,state,level,playback_within_geofence_only) VALUES
 (9101,'ZZ-TEST',NOW(),'ZZ-TEST circle','Delhi','ZZ-TEST Delhi Circle',0,'ACTIVE','+05:30','Industry',115,0,24,0,0,7392,'site',0,0,'New Delhi','Delhi',2,0),
 (9102,'ZZ-TEST',NOW(),'ZZ-TEST circle','Mumbai','ZZ-TEST Maharashtra Circle',0,'ACTIVE','+05:30','Industry',115,0,24,0,0,7392,'site',0,0,'Mumbai','Maharashtra',2,0),
 (9103,'ZZ-TEST',NOW(),'ZZ-TEST circle','Chennai','ZZ-TEST Tamil Nadu Circle',0,'ACTIVE','+05:30','Industry',115,0,24,0,0,7392,'site',0,0,'Chennai','Tamil Nadu',2,0);

INSERT INTO asset_class (id,created_by,created_date,description,icon,is_customer_managed,name,client_id)
 VALUES (9101,'ZZ-TEST',NOW(),'ZZ-TEST mail van',NULL,1,'ZZ-TEST Mail Van',115);

-- 300 fake devices + vehicles. IMEI = 9900000 + 8 digits (not a real range)
INSERT INTO imei_edge_device (imei_number,edge_device_id,sim_card_number,client_id)
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<300)
SELECT CONCAT('9900000',LPAD(i,8,'0')), CONCAT('ZZ-EDGE-',LPAD(i,4,'0')), CONCAT('ZZ-SIM-',LPAD(i,4,'0')), 115 FROM n;

INSERT INTO asset (id,created_by,created_date,description,is_anonymous,is_disabled,is_idling_enabled,is_qr_configured,
                   is_trip_path_geo_fence,name,asset_class_id,imei_number,site_id)
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<300)
SELECT 90000+i,'ZZ-TEST',NOW(),'ZZ-TEST vehicle',0,0,0,0,0,
       CONCAT('ZZ-',ELT(1+(i MOD 3),'DL1C','MH01','TN09'),'-',LPAD(i,4,'0')),
       9101, CONCAT('9900000',LPAD(i,8,'0')), 9101+(i MOD 3)
FROM n;

-- 90 fake alerts spread over the vehicles, last 3 days
INSERT INTO alert_base (created_by,created_date,alert_code,alert_desc,alert_status,alert_type,alert_value,category,is_deleted,
                        latitude,longitude,priority,asset_id,client_id,site_id)
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<90)
SELECT 'ZZ-TEST', NOW() - INTERVAL (i*47) MINUTE, CONCAT('ZZ-AL-',LPAD(i,4,'0')),
       CONCAT('ZZ-TEST ',ELT(1+(i MOD 7),'overspeed','route deviation','tamper','power cut','device offline','prolonged stoppage','late trip')),
       IF(i MOD 4=0,'DONE','OPEN'), 'ALERT', NULL,
       ELT(1+(i MOD 7),'HIGH_SPEED','ROUTE_DEVIATION','TAMPER','POWER_CUT','DEVICE_OFFLINE','PROLONGED_STOPPAGE','LATE_TRIP'),
       0, 28.6+(i MOD 10)/100, 77.2+(i MOD 10)/100,
       ELT(1+(i MOD 3),'HIGH','MEDIUM','LOW'), 90000+1+((i*7) MOD 300), 115, 9101+(i MOD 3)
FROM n;

SET FOREIGN_KEY_CHECKS=1;

-- ---- extra reference rows the menu/permission endpoints need (copied read-only from `cog`; trimmed so no recipient/contact settings come along)
USE cog_dop_qa;
SET FOREIGN_KEY_CHECKS=0;
INSERT INTO general_constant (id,constant_value,name,type,value,asset_id,client_id,user_id)
  SELECT id,constant_value,name,type,value,asset_id,client_id,user_id FROM cog.general_constant WHERE id IN (SELECT type FROM module UNION SELECT group_by FROM sub_module);
INSERT INTO sub_module_params (id,icon,is_passcode_protected,name,path,popup,sequence,module_id,parent,sub_module_id,sub_module_item_id,type)
  SELECT id,icon,is_passcode_protected,name,path,popup,sequence,module_id,parent,sub_module_id,sub_module_item_id,type FROM cog.sub_module_params;

-- ---- a second ROOT user (can list all users in Users & roles) and a non-super manager
INSERT INTO `user` (id,created_by,created_date,country_code,email,first_name,is_active,last_name,login_count,mobile,password,username,client_id,primary_role) VALUES
  (9007,'ZZ-TEST',NOW(),'+91','zz-root2@example.invalid','ZZ-TEST',1,'Root2',0,'0000000007','__HASH__','zz_root2',115,184);
INSERT INTO user_role_mapping (role_id,user_id) VALUES (184,9007);
INSERT INTO user_site_mapping (site_id,user_id) VALUES (7392,9007);
INSERT INTO role (id,created_by,created_date,description,is_customer_managed,name,client_id) VALUES (9100,'ZZ-TEST',NOW(),'ZZ-TEST manager (non-super)',1,'ZZ-TEST Manager',115);
INSERT INTO role_sub_module_mapping (is_delete_access,is_read_access,is_write_access,role_id,sub_module_id,is_favourite,is_visible_in_configurator)
  SELECT 1,1,1,9100,id,0,0 FROM sub_module WHERE identifier IN ('User','Role','Alert','Fleet','Map','Asset','Shift');
INSERT INTO `user` (id,created_by,created_date,country_code,email,first_name,is_active,last_name,login_count,mobile,password,username,client_id,primary_role) VALUES
  (9006,'ZZ-TEST',NOW(),'+91','zz-manager@example.invalid','ZZ-TEST',1,'Manager',0,'0000000006','__HASH__','zz_manager',115,9100);
INSERT INTO user_role_mapping (role_id,user_id) VALUES (9100,9006);
INSERT INTO user_site_mapping (site_id,user_id) VALUES (7392,9006);
-- SUPERUSER role + user (all permissions via '*')
INSERT INTO role (id,created_by,created_date,description,is_customer_managed,name,client_id) VALUES (9004,'ZZ-TEST',NOW(),'ZZ-TEST full access',1,'SUPERUSER',115);
INSERT INTO `user` (id,created_by,created_date,country_code,email,first_name,is_active,last_name,login_count,mobile,password,username,client_id,primary_role) VALUES
  (9005,'ZZ-TEST',NOW(),'+91','zz-super@example.invalid','ZZ-TEST',1,'Super',0,'0000000005','__HASH__','zz_super',115,9004);
INSERT INTO user_role_mapping (role_id,user_id) VALUES (9004,9005);
INSERT INTO user_site_mapping (site_id,user_id) VALUES (7392,9005);
SET FOREIGN_KEY_CHECKS=1;
-- alerts created by the seed need approval_level (the backend reads it into a primitive long)
UPDATE alert_base SET approval_level=0, escalation_level=0 WHERE approval_level IS NULL;
