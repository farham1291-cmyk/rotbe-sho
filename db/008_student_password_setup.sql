UPDATE pendar.users
SET force_password = false
WHERE role = 'student' AND force_password;
