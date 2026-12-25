// Both result publishers resolve the same account's devices, including installation fallback.
export const rosterDevices = `SELECT player_id,assigned_at::text AS stamp,extract(epoch from assigned_at)*1000 AS ms,group_name,
            array(SELECT device::text FROM (
              SELECT d.user_id AS device FROM config_experiment_devices d WHERE d.experiment_id=$1 AND d.player_id=p.player_id
              UNION ALL SELECT installation_id WHERE NOT EXISTS (SELECT 1 FROM config_experiment_devices d
                WHERE d.experiment_id=$1 AND d.player_id=p.player_id)) ids
              WHERE NOT EXISTS (SELECT 1 FROM config_experiment_devices other WHERE other.experiment_id=$1
                AND other.user_id=device AND other.player_id<>p.player_id)
              AND NOT EXISTS (SELECT 1 FROM players other JOIN config_enrollments m ON m.player_id=other.id
                WHERE other.installation_id=device AND other.id<>p.player_id AND m.experiment_id=$1)
              LIMIT 33) AS devices,
            (SELECT count(*) FROM (SELECT 1 FROM config_experiment_devices d WHERE d.experiment_id=$1
              AND d.player_id=p.player_id LIMIT 33) n) AS reported
          FROM page p`;

export const ambiguousDevices = (devices: string[], reported: string | number) =>
  devices.length !== Math.max(1, Number(reported)) || devices.length > 32;
