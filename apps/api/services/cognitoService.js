const {
    CognitoIdentityProviderClient,
    SignUpCommand,
    InitiateAuthCommand,
    AdminInitiateAuthCommand,
    AdminGetUserCommand,
    GetUserCommand,
    ConfirmSignUpCommand,
    ForgotPasswordCommand,
    ConfirmForgotPasswordCommand,
    ChangePasswordCommand,
    ResendConfirmationCodeCommand,
    DeleteUserCommand,
    AdminSetUserPasswordCommand,
    AdminCreateUserCommand,
    AssociateSoftwareTokenCommand,
    VerifySoftwareTokenCommand,
    SetUserMFAPreferenceCommand,
    ListDevicesCommand,
    ForgetDeviceCommand,
    GlobalSignOutCommand,
    ListUsersCommand,
    UpdateUserAttributesCommand,
    VerifyUserAttributeCommand,
    RespondToAuthChallengeCommand
} = require("@aws-sdk/client-cognito-identity-provider");
const crypto = require("crypto");

const client = new CognitoIdentityProviderClient({
    region: process.env.AWS_REGION
});

const clientId = process.env.COGNITO_CLIENT_ID;
const clientSecret = process.env.COGNITO_CLIENT_SECRET;

function calculateSecretHash(username) {
    const normalizedUsername = username.toLowerCase();
    const hash = crypto
        .createHmac("SHA256", clientSecret)
        .update(normalizedUsername + clientId)
        .digest("base64");
    console.log(`SecretHash for ${normalizedUsername}: ${hash.substring(0, 5)}...`);
    return hash;
}

exports.generateUsernameFromEmail = (email) => {
    // Take the part before '@' and lowercase it for consistency
    return email.split('@')[0].replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase();
}

exports.signUp = async (email, password, username) => {
    const cognitoUsername = exports.generateUsernameFromEmail(email);
    const params = {
        ClientId: clientId,
        SecretHash: calculateSecretHash(cognitoUsername),
        Username: cognitoUsername,
        Password: password,
        UserAttributes: [
            { Name: "email", Value: email },
            { Name: "preferred_username", Value: username },
        ],
    };
    const command = new SignUpCommand(params);
    return await client.send(command);
};

exports.confirmSignUp = async (username, code) => {
    const normalizedUsername = username.toLowerCase();
    const params = {
        ClientId: clientId,
        SecretHash: calculateSecretHash(normalizedUsername),
        Username: normalizedUsername,
        ConfirmationCode: code,
    };
    const command = new ConfirmSignUpCommand(params);
    return await client.send(command);
};

exports.login = async (username, password) => {
    const normalizedUsername = username.toLowerCase();
    const secretHash = calculateSecretHash(normalizedUsername);
    const params = {
        AuthFlow: "USER_PASSWORD_AUTH",
        ClientId: clientId,
        AuthParameters: {
            USERNAME: normalizedUsername,
            PASSWORD: password,
            SECRET_HASH: secretHash,
        },
    };
    console.log('InitiateAuth params:', { ...params, AuthParameters: { ...params.AuthParameters, PASSWORD: '***' } });
    const command = new InitiateAuthCommand(params);
    return await client.send(command);
};

exports.getUser = async (accessToken) => {
    const params = {
        AccessToken: accessToken,
    };
    const command = new GetUserCommand(params);
    return await client.send(command);
};

exports.confirmPassword = async (accessToken, password) => {
    // Get user to get the email and username
    const user = await exports.getUser(accessToken);
    const emailAttr = user.UserAttributes.find(attr => attr.Name === 'email');
    const email = emailAttr?.Value;

    // Use the calculated username from email for consistent SecretHash
    const username = email ? exports.generateUsernameFromEmail(email) : user.Username;

    // Try to login again to verify password
    const normalizedUsername = username.toLowerCase();
    const secretHash = calculateSecretHash(normalizedUsername);
    const params = {
        AuthFlow: "USER_PASSWORD_AUTH",
        ClientId: clientId,
        AuthParameters: {
            USERNAME: normalizedUsername,
            PASSWORD: password,
            SECRET_HASH: secretHash,
        },
    };
    const command = new InitiateAuthCommand(params);
    return await client.send(command);
};

exports.resendConfirmationCode = async (username) => {
    const normalizedUsername = username.toLowerCase();
    const params = {
        ClientId: clientId,
        SecretHash: calculateSecretHash(normalizedUsername),
        Username: normalizedUsername,
    };
    const command = new ResendConfirmationCodeCommand(params);
    return await client.send(command);
};

exports.getUserByUsername = async (username) => {
    const normalizedUsername = username.toLowerCase();

    // 1. Try AdminGetUser (checks if it's the primary Username/normalized email)
    try {
        const params = {
            UserPoolId: process.env.COGNITO_USER_POOL_ID,
            Username: normalizedUsername,
        };
        const command = new AdminGetUserCommand(params);
        return await client.send(command);
    } catch (err) {
        if (err.name !== 'UserNotFoundException') throw err;
    }

    // 2. Try ListUsers with filter (checks preferred_username)
    const params = {
        UserPoolId: process.env.COGNITO_USER_POOL_ID,
        Filter: `preferred_username = "${username}"`,
        Limit: 1
    };
    const command = new ListUsersCommand(params);
    const result = await client.send(command);

    if (result.Users && result.Users.length > 0) {
        return result.Users[0];
    }

    throw { name: 'UserNotFoundException', message: 'User not found' };
};

exports.forgotPassword = async (username) => {
    const normalizedUsername = username.toLowerCase();
    const params = {
        ClientId: clientId,
        SecretHash: calculateSecretHash(normalizedUsername),
        Username: normalizedUsername,
    };
    const command = new ForgotPasswordCommand(params);
    return await client.send(command);
};

exports.confirmForgotPassword = async (username, code, newPassword) => {
    const normalizedUsername = username.toLowerCase();
    const params = {
        ClientId: clientId,
        SecretHash: calculateSecretHash(normalizedUsername),
        Username: normalizedUsername,
        ConfirmationCode: code,
        Password: newPassword,
    };
    const command = new ConfirmForgotPasswordCommand(params);
    return await client.send(command);
};

exports.changePassword = async (accessToken, oldPassword, newPassword) => {
    const params = {
        AccessToken: accessToken,
        PreviousPassword: oldPassword,
        ProposedPassword: newPassword,
    };
    const command = new ChangePasswordCommand(params);
    return await client.send(command);
};

exports.refreshTokensWithUsername = async (refreshToken, username) => {
    const params = {
        AuthFlow: "REFRESH_TOKEN_AUTH",
        ClientId: clientId,
        AuthParameters: {
            REFRESH_TOKEN: refreshToken,
            SECRET_HASH: calculateSecretHash(username),
        },
    };

    const command = new InitiateAuthCommand(params);
    return await client.send(command);
};

exports.updateUserEmail = async (accessToken, newEmail) => {
    try {
        const params = {
            AccessToken: accessToken,
            UserAttributes: [
                { Name: "email", Value: newEmail }
            ]
        };
        const command = new UpdateUserAttributesCommand(params);
        const response = await client.send(command);

        // Return code delivery details so frontend knows where code was sent
        return {
            deliveryDetails: response.CodeDeliveryDetailsList?.[0] || {}
        };
    } catch (error) {
        console.error('Cognito UpdateUserAttributes Error:', error);
        throw error;
    }
};

exports.verifyUserAttribute = async (accessToken, attributeName, code) => {
    try {
        const params = {
            AccessToken: accessToken,
            AttributeName: attributeName,
            Code: code
        };
        const command = new VerifyUserAttributeCommand(params);
        return await client.send(command);
    } catch (error) {
        console.error('Cognito VerifyUserAttribute Error:', error);
        throw error;
    }
};

exports.deleteUser = async (accessToken) => {
    const params = {
        AccessToken: accessToken,
    };
    const command = new DeleteUserCommand(params);
    return await client.send(command);
};

exports.adminCreateUser = async (email, username) => {
    const cognitoUsername = exports.generateUsernameFromEmail(email);
    const params = {
        UserPoolId: process.env.COGNITO_USER_POOL_ID,
        Username: cognitoUsername,
        UserAttributes: [
            { Name: "email", Value: email },
            { Name: "email_verified", Value: "true" },
            { Name: "preferred_username", Value: username },
        ],
        MessageAction: "SUPPRESS", // Don't send invitation email
    };
    const command = new AdminCreateUserCommand(params);
    return await client.send(command);
};

exports.adminSetUserPassword = async (username, password) => {
    const params = {
        UserPoolId: process.env.COGNITO_USER_POOL_ID,
        Username: username,
        Password: password,
        Permanent: true,
    };
    const command = new AdminSetUserPasswordCommand(params);
    return await client.send(command);
};

exports.adminLogin = async (username, password) => {
    const params = {
        AuthFlow: "ADMIN_NO_SRP_AUTH",
        UserPoolId: process.env.COGNITO_USER_POOL_ID,
        ClientId: clientId,
        AuthParameters: {
            USERNAME: username,
            PASSWORD: password,
            SECRET_HASH: calculateSecretHash(username),
        },
    };
    const command = new AdminInitiateAuthCommand(params);
    return await client.send(command);
};

exports.parseIdToken = (idToken) => {
    try {
        const base64Url = idToken.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = Buffer.from(base64, 'base64').toString('utf8');
        return JSON.parse(jsonPayload);
    } catch (e) {
        console.error("Error parsing ID token:", e);
        return null;
    }
};

exports.associateSoftwareToken = async (accessToken) => {
    const params = {
        AccessToken: accessToken,
    };
    const command = new AssociateSoftwareTokenCommand(params);
    return await client.send(command);
};

exports.verifySoftwareToken = async (accessToken, code, deviceName) => {
    const params = {
        AccessToken: accessToken,
        UserCode: code,
        FriendlyDeviceName: deviceName || 'Default Device'
    };
    const command = new VerifySoftwareTokenCommand(params);
    return await client.send(command);
};

exports.setUserMFAPreference = async (accessToken, softwareTokenEnabled) => {
    const params = {
        AccessToken: accessToken,
        SoftwareTokenMfaSettings: {
            Enabled: softwareTokenEnabled,
            PreferredMfa: softwareTokenEnabled
        }
    };
    const command = new SetUserMFAPreferenceCommand(params);
    return await client.send(command);
};

exports.listDevices = async (accessToken) => {
    const params = {
        AccessToken: accessToken,
        Limit: 10
    };
    const command = new ListDevicesCommand(params);
    return await client.send(command);
};

exports.forgetDevice = async (accessToken, deviceKey) => {
    const params = {
        AccessToken: accessToken,
        DeviceKey: deviceKey
    };
    const command = new ForgetDeviceCommand(params);
    return await client.send(command);
};

exports.globalSignOut = async (accessToken) => {
    const params = {
        AccessToken: accessToken
    };
    const command = new GlobalSignOutCommand(params);
    return await client.send(command);
};

exports.respondToAuthChallenge = async (username, session, code) => {
    const normalizedUsername = username.toLowerCase();
    const secretHash = calculateSecretHash(normalizedUsername);

    const params = {
        ChallengeName: "SOFTWARE_TOKEN_MFA",
        ClientId: clientId,
        Session: session,
        ChallengeResponses: {
            USERNAME: normalizedUsername,
            SOFTWARE_TOKEN_MFA_CODE: code,
            SECRET_HASH: secretHash,
        },
    };
    const command = new RespondToAuthChallengeCommand(params);
    return await client.send(command);
};